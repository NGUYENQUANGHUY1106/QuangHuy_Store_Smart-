import type {
  CatalogImage,
  NamedResource,
  Page,
  Product,
  ProductDetail,
  Reply,
  Review,
  Variant,
} from '../types/catalog'
import { apiOrigin } from './origin'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function named(value: unknown): value is NamedResource {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.slug === 'string'
  )
}

function product(value: unknown): value is Product {
  return (
    isRecord(value) &&
    named(value.brand) &&
    named(value.category) &&
    (value.thumbnail === null || typeof value.thumbnail === 'string') &&
    (value.from_price === undefined || typeof value.from_price === 'string') &&
    typeof value.in_stock === 'boolean' &&
    named(value)
  )
}

function variant(value: unknown): value is Variant {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.sku === 'string' &&
    typeof value.color === 'string' &&
    typeof value.size === 'string' &&
    typeof value.unit_price === 'string' &&
    typeof value.stock_qty === 'number'
  )
}

function image(value: unknown): value is CatalogImage {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.url === 'string' &&
    typeof value.alt_text === 'string' &&
    typeof value.sort_order === 'number' &&
    (value.variant_id === null || typeof value.variant_id === 'string')
  )
}

function parseList<T>(
  value: unknown,
  guard: (entry: unknown) => entry is T,
): T[] {
  if (!Array.isArray(value) || !value.every(guard))
    throw new Error('Dữ liệu cửa hàng không đúng định dạng.')
  return value
}

function parsePage<T>(
  value: unknown,
  guard: (entry: unknown) => entry is T,
): Page<T> {
  if (
    !isRecord(value) ||
    typeof value.count !== 'number' ||
    (value.next !== null && typeof value.next !== 'string')
  ) {
    throw new Error('Dữ liệu phân trang không hợp lệ.')
  }
  return {
    count: value.count,
    next: value.next,
    results: parseList(value.results, guard),
  }
}

async function get(path: string, signal: AbortSignal): Promise<unknown> {
  if (!apiOrigin) throw new Error('Cần cấu hình địa chỉ API trong mobile/.env.')
  const response = await fetch(apiOrigin + path, {
    signal,
    headers: { Accept: 'application/json' },
  })
  if (response.status === 404) throw new Error('Không tìm thấy dữ liệu.')
  if (!response.ok)
    throw new Error('Không tải được dữ liệu cửa hàng. Vui lòng thử lại.')
  return response.json()
}

export async function products(
  filters: Record<string, string | readonly string[]>,
  signal: AbortSignal,
) {
  const params = new URLSearchParams(
    Object.entries(filters).flatMap(([key, value]) =>
      (typeof value === 'string' ? [value] : value)
        .filter(Boolean)
        .map((item) => [key, item]),
    ),
  )
  params.set('page_size', '12')
  return parsePage(await get('/products?' + params.toString(), signal), product)
}

export async function resources(
  kind: 'categories' | 'brands',
  signal: AbortSignal,
) {
  const items: NamedResource[] = []
  let page = 1
  for (;;) {
    const result = parsePage(await get(`/${kind}?page=${page}`, signal), named)
    items.push(...result.results)
    if (!result.next) return items
    page += 1
  }
}

export async function suggestions(query: string, signal: AbortSignal) {
  const result = await get(
    '/search/suggestions?q=' + encodeURIComponent(query),
    signal,
  )
  if (!isRecord(result)) throw new Error('Không đọc được gợi ý.')
  return {
    products: parseList(result.products, product),
    categories: parseList(result.categories, named),
  }
}

export async function detail(
  slug: string,
  signal: AbortSignal,
): Promise<ProductDetail> {
  const result = await get('/products/' + encodeURIComponent(slug), signal)
  if (!isRecord(result)) throw new Error('Không đọc được thông tin sản phẩm.')
  const { description, images, variants } = result
  if (typeof description !== 'string' || !product(result)) {
    throw new Error('Không đọc được thông tin sản phẩm.')
  }
  return {
    ...result,
    description,
    images: parseList(images, image),
    variants: parseList(variants, variant),
  }
}

function comment(value: unknown): value is Omit<Reply, 'from_shop'> {
  return (
    isRecord(value) &&
    typeof value.id === 'number' &&
    typeof value.author === 'string' &&
    typeof value.body === 'string' &&
    (value.avatar_url === null || typeof value.avatar_url === 'string') &&
    typeof value.created_at === 'string'
  )
}

function reply(value: unknown): value is Reply {
  return (
    isRecord(value) && typeof value.from_shop === 'boolean' && comment(value)
  )
}

function review(value: unknown): value is Review {
  return (
    isRecord(value) &&
    typeof value.rating === 'number' &&
    typeof value.product_name === 'string' &&
    typeof value.size === 'string' &&
    typeof value.color === 'string' &&
    (value.thumbnail === null || typeof value.thumbnail === 'string') &&
    Array.isArray(value.replies) &&
    value.replies.every(reply) &&
    comment(value)
  )
}

export async function reviews(slug: string, page: number, signal: AbortSignal) {
  return parsePage(
    await get(
      `/products/${encodeURIComponent(slug)}/reviews?page=${page}`,
      signal,
    ),
    review,
  )
}
