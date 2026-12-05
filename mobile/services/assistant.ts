import { apiOrigin } from './origin'

export type AssistantVariant = {
  id: string
  size: string
  color: string
  unit_price: string
  stock_qty: number
  thumbnail: string | null
}
export type AssistantCard = {
  id: string
  slug: string
  name: string
  brand: string
  thumbnail: string | null
  variants: AssistantVariant[]
  requested_qty?: number
}
type CheckoutPreview = {
  confirmation: string
  recipient?: string
  phone_suffix?: string
  street?: string
  product: string
  size: string
  color: string
  quantity: number
  subtotal: string
  discount: string
  shipping: string
  total: string
}

export type AssistantThread = {
  selection_card?: AssistantCard | null
  selection?: {
    slug?: string
    variant_id?: string
    quantity?: number
  } | null
  shipping_choices?: { number: number; street: string; recipient: string }[]
  cart_changed?: boolean

  checkout_preview?: CheckoutPreview | null
  id: string | null
  enabled: boolean
  ai_available?: boolean
  greeting: string
  suggestions: string[]
  messages: {
    id: number
    role: string
    text: string
    cards: AssistantCard[]
  }[]
}
export type AssistantUser = {
  id: string
  email: string
  display_name: string
  phone?: string
}
type Tokens = { access: string; refresh: string }
let tokens: Tokens | undefined
let refresh: { session: Tokens; task: Promise<Tokens> } | undefined
let sessionRevision = 0

class AssistantError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

async function request<T>(
  path: string,
  init: RequestInit,
  access?: string,
): Promise<T> {
  if (!apiOrigin) throw new Error('Kiểm tra địa chỉ API trong mobile/.env.')
  const headers = new Headers(init.headers)
  if (access) headers.set('Authorization', `Bearer ${access}`)
  if (init.body) headers.set('Content-Type', 'application/json')
  const response = await fetch(`${apiOrigin}${path}`, { ...init, headers })
  if (response.status === 204) return undefined as T
  const body = await response.json().catch(() => null)
  if (!response.ok)
    throw new AssistantError(
      response.status,
      body?.error?.message ??
        body?.detail ??
        `Máy chủ trả lỗi ${response.status}.`,
    )
  return body
}

export async function assistantApi<T>(
  path: string,
  data?: object,
  headers?: Record<string, string>,
  method = data ? 'POST' : 'GET',
): Promise<T> {
  const init: RequestInit = {
    method,
    body: data ? JSON.stringify(data) : undefined,
    headers,
  }
  const session = tokens
  const revision = sessionRevision
  try {
    return await request<T>(path, init, session?.access)
  } catch (failure) {
    if (
      !(failure instanceof AssistantError) ||
      failure.status !== 401 ||
      !session ||
      !tokens ||
      sessionRevision !== revision
    )
      throw failure
    if (session === tokens) {
      if (refresh?.session !== session) {
        const task = request<Tokens>('/auth/refresh', {
          method: 'POST',
          body: JSON.stringify({ refresh: session.refresh }),
        }).finally(() => {
          if (refresh?.session === session) refresh = undefined
        })
        refresh = { session, task }
      }
      const next = await refresh.task
      if (!tokens || sessionRevision !== revision) throw failure
      if (session === tokens) tokens = next
    }
    return request<T>(path, init, tokens.access)
  }
}

export async function assistantLogin(email: string, password: string) {
  const result = await request<Tokens & { user: AssistantUser }>(
    '/auth/login',
    { method: 'POST', body: JSON.stringify({ email, password }) },
  )
  sessionRevision += 1
  tokens = { access: result.access, refresh: result.refresh }
  return result.user
}

export async function assistantLogout() {
  const current = tokens
  sessionRevision += 1
  tokens = undefined
  if (current)
    await request(
      '/auth/logout',
      { method: 'POST', body: JSON.stringify({ refresh: current.refresh }) },
      current.access,
    )
}
