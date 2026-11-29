function configuredOrigin(value: string | undefined) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', 'your_pc_lan_ip'].includes(
        url.hostname.toLowerCase(),
      )
    )
      return undefined
    return url.origin
  } catch {
    return undefined
  }
}

export const apiOrigin = configuredOrigin(process.env.EXPO_PUBLIC_API_BASE_URL)
export const webOrigin = configuredOrigin(process.env.EXPO_PUBLIC_WEB_BASE_URL)

export function resolveStoreUrl(path: string, origin = webOrigin) {
  if (!origin || !path.startsWith('/')) return undefined
  try {
    const url = new URL(path, origin)
    return url.origin === origin ? url.href : undefined
  } catch {
    return undefined
  }
}

export function storeNavigationUrl(path: string, request?: string) {
  const resolved = resolveStoreUrl(path)
  if (!resolved || !request || !/^[0-9-]{1,30}$/.test(request)) return resolved
  const url = new URL(resolved)
  // A distinct URL lets a shortcut reopen the same route after in-page navigation.
  url.searchParams.set('qhs_mobile_nav', request)
  return url.href
}

export function imageUrl(path?: string | null) {
  if (!path || path.endsWith('/product-placeholder.svg')) return undefined
  try {
    const url = new URL(
      path,
      path.startsWith('/media/') ? apiOrigin : webOrigin,
    )
    return url.origin === apiOrigin || url.origin === webOrigin
      ? url.href
      : undefined
  } catch {
    return undefined
  }
}
