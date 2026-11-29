export type NamedResource = { id: string; slug: string; name: string }
export type Page<T> = { count: number; next: string | null; results: T[] }

export type Product = NamedResource & {
  brand: NamedResource
  category: NamedResource
  thumbnail: string | null
  from_price?: string
  in_stock: boolean
}

export type Variant = {
  id: string
  sku: string
  size: string
  color: string
  unit_price: string
  stock_qty: number
}

export type CatalogImage = {
  id: string
  url: string
  alt_text: string
  variant_id: string | null
  sort_order: number
}

export type ProductDetail = Product & {
  description: string
  variants: Variant[]
  images: CatalogImage[]
}

export type Reply = {
  id: number
  author: string
  avatar_url: string | null
  body: string
  created_at: string
  from_shop: boolean
}

export type Review = Omit<Reply, 'from_shop'> & {
  rating: number
  product_name: string
  thumbnail: string | null
  color: string
  size: string
  replies: Reply[]
}
