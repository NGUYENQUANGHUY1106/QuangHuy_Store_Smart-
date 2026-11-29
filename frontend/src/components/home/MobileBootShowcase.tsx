import { CircularBootShowcase } from './CircularBootShowcase'

export default function MobileBootShowcase() {
  return (
    <main className="mobile-boot-showcase">
      <CircularBootShowcase
        onOpenProduct={(slug) => window.location.assign(`/products/${slug}`)}
      />
    </main>
  )
}
