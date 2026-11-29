import type { ProductDetail } from '../types/catalog'

const vnd = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
})
export function formatVnd(value?: string) {
  return value !== undefined && Number.isFinite(Number(value))
    ? vnd.format(Number(value))
    : 'Xem giá theo biến thể'
}

export function galleryForColor(product: ProductDetail, color: string) {
  const ids = new Set(
    product.variants
      .filter((variant) => variant.color === color)
      .map((variant) => variant.id),
  )
  const own = product.images.filter(
    (image) => image.variant_id && ids.has(image.variant_id),
  )
  const shared = product.images.filter((image) => image.variant_id === null)
  return [...own, ...shared]
}
