import { Outlet } from 'react-router-dom'
import { Footer } from '../components/Footer'
import { Header } from '../components/Header'
import { CustomerProductChat } from '../components/CustomerProductChat'
import { ShoppingAssistant } from '../components/ShoppingAssistant'
import type { ReactNode } from 'react'
import { isMobileShell } from '../utils/mobileShell'

export function CustomerLayout({ children }: { children?: ReactNode }) {
  const embedded = isMobileShell()
  return (
    <CustomerProductChat>
      <div
        className={
          embedded ? 'customer-layout mobile-shell' : 'customer-layout'
        }
      >
        {!embedded && <Header />}
        <main className="customer-main">{children ?? <Outlet />}</main>
        {!embedded && <Footer />}
        {!embedded && <ShoppingAssistant />}
      </div>
    </CustomerProductChat>
  )
}
