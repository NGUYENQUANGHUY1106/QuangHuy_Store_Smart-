import { useEffect, useState } from 'react'
import { fetchAdminProductImage, productImageUrl } from '../services/mockApi'

export function AdminProductImage({
  path,
  status,
  alt = '',
}: {
  path?: string | null
  status: string
  alt?: string
}) {
  const privateImageId =
    status !== 'published'
      ? path?.match(/^\/media\/catalog-db\/([\da-f-]+)$/i)?.[1]
      : undefined
  const [preview, setPreview] = useState<{ id: string; url: string }>()

  useEffect(() => {
    if (!privateImageId) return
    const controller = new AbortController()
    let url: string | undefined
    void fetchAdminProductImage(privateImageId, controller.signal)
      .then((blob: Blob) => {
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setPreview({ id: privateImageId, url })
      })
      .catch(() => {
        if (!controller.signal.aborted) setPreview(undefined)
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [privateImageId])

  const src = privateImageId
    ? preview?.id === privateImageId
      ? preview.url
      : productImageUrl(null)
    : productImageUrl(path)
  return <img src={src} alt={alt} loading="lazy" />
}
