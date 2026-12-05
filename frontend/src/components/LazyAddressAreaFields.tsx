import { lazy, Suspense, type ComponentProps } from 'react'

const AreaFields = lazy(() => import('./AddressAreaFields'))

export function AddressAreaFields(props: ComponentProps<typeof AreaFields>) {
  return (
    <Suspense
      fallback={
        <p className="full-field" role="status">
          Đang tải danh mục địa chỉ…
        </p>
      }
    >
      <AreaFields {...props} />
    </Suspense>
  )
}
