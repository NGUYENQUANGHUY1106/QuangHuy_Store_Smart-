const assert = require('node:assert/strict')
const test = require('node:test')

process.env.EXPO_PUBLIC_WEB_BASE_URL ||= 'https://shop.example.test'
const {
  resolveStoreUrl,
  storeNavigationUrl,
} = require('../.expo/test-build/services/origin.js')
const { galleryForColor } = require('../.expo/test-build/utils/catalog.js')
const {
  detail,
  products,
  resources,
  reviews,
  suggestions,
} = require('../.expo/test-build/services/catalog.js')

test('native routes cannot navigate the authenticated view outside the configured origin', () => {
  assert.equal(
    resolveStoreUrl('/account'),
    process.env.EXPO_PUBLIC_WEB_BASE_URL + '/account',
  )
  for (const path of [
    '//other.example.test/login',
    '/\\other.example.test',
    'https://shop.example.test/',
    'javascript:alert(1)',
  ]) {
    assert.equal(resolveStoreUrl(path), undefined)
  }
})

test('reopening checkout keeps its checkout parameters and review fragment', () => {
  const first = new URL(
    storeNavigationUrl('/checkout?product=boot&variant=x&qty=2#reviews', '1'),
  )
  const second = new URL(
    storeNavigationUrl('/checkout?product=boot&variant=x&qty=2#reviews', '2'),
  )
  assert.notEqual(first.href, second.href)
  assert.equal(second.searchParams.get('product'), 'boot')
  assert.equal(second.searchParams.get('variant'), 'x')
  assert.equal(second.searchParams.get('qty'), '2')
  assert.equal(second.hash, '#reviews')
})

test('gallery matches variant IDs and falls back to product-wide photos', () => {
  const product = {
    variants: [
      { id: 'r', color: 'Đỏ' },
      { id: 'b', color: 'Đen' },
    ],
    images: [
      { id: 'shoe-black', variant_id: 'b' },
      { id: 'shoe-red', variant_id: 'r' },
      { id: 'both', variant_id: null },
      { id: 'old', variant_id: 'unknown' },
    ],
  }
  assert.deepEqual(
    galleryForColor(product, 'Đỏ').map((image) => image.id),
    ['shoe-red', 'both'],
  )
  assert.deepEqual(
    galleryForColor(product, 'Đen').map((image) => image.id),
    ['shoe-black', 'both'],
  )
})

test(
  'read-only catalog, thumbnails, detail and reviews on the shared backend',
  {
    skip: !process.env.EXPO_PUBLIC_API_BASE_URL,
  },
  async () => {
    const signal = AbortSignal.timeout(15000)
    const [categories, brands, list, matches] = await Promise.all([
      resources('categories', signal),
      resources('brands', signal),
      products({ category: 'giay-bong-da' }, signal),
      suggestions('giày', signal),
    ])
    assert.ok(
      categories.length &&
        brands.length &&
        list.count &&
        matches.products.length,
    )
    const target = await detail(list.results[0].slug, signal)
    assert.ok(target.variants.length)
    assert.equal(typeof (await reviews(target.slug, 1, signal)).count, 'number')
    const image = target.thumbnail
    assert.ok(image)
    const url = new URL(image, process.env.EXPO_PUBLIC_API_BASE_URL)
    const response = await fetch(url, { signal })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /^image\//)
  },
)
