import type { Href } from 'expo-router'

let nextRequest = 0

export function storeRoute(
  path: string,
  tab: '/store' | '/more' = '/store',
): Href {
  return {
    pathname: tab,
    params: { path, request: String(++nextRequest) },
  }
}

export const webProductPath = (slug: string) =>
  '/products/' + encodeURIComponent(slug)

export function checkoutPath(slug: string, variant: string, quantity: number) {
  const query = new URLSearchParams({
    product: slug,
    variant,
    qty: String(quantity),
  })
  return '/checkout?' + query.toString()
}
