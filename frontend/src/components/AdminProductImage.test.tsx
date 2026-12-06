import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { AdminProductImage } from './AdminProductImage'

afterEach(() => {
  sessionStorage.removeItem('qhs-access-token')
  vi.unstubAllGlobals()
})

test('loads a draft photo with admin authorization and releases the preview URL', async () => {
  sessionStorage.setItem('qhs-access-token', 'test-token')
  const request = vi.fn(async () => ({
    ok: true,
    status: 200,
    blob: async () => new Blob(),
  }))
  const revoke = vi.fn()
  vi.stubGlobal('fetch', request)
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, {
      createObjectURL: () => 'blob:photo',
      revokeObjectURL: revoke,
    }),
  )
  const id = 'acc00000-0000-4000-8000-000000000000'
  const { unmount } = render(
    <AdminProductImage
      path={`/media/catalog-db/${id}`}
      status="draft"
      alt="Ảnh bản nháp"
    />,
  )
  await waitFor(() =>
    expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:photo'),
  )
  expect(request).toHaveBeenCalledWith(
    expect.stringMatching(new RegExp(`/admin/media/${id}$`)),
    expect.objectContaining({
      headers: { Authorization: 'Bearer test-token' },
    }),
  )
  unmount()
  expect(revoke).toHaveBeenCalledWith('blob:photo')
})
