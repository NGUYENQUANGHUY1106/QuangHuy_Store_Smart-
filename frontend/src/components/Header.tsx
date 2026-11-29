import {
  ChevronDown,
  Menu,
  Search,
  ShoppingBag,
  UserRound,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { Button } from './Button'
import { ProfileAvatar } from './ReviewDetails'
import { useCart } from '../context/CartContext'
import { useAuth } from '../context/AuthContext'
import { mockApi, productImageUrl } from '../services/mockApi'

type SuggestedProduct = {
  id: string
  slug: string
  name: string
  thumbnail: string | null
}

const navigation = [
  { label: 'Trang chủ', href: '/' },
  { label: 'Giày bóng đá', href: '/category/giay-bong-da' },
  { label: 'Quần áo', href: '/category/quan-ao-the-thao' },
  { label: 'Thương hiệu', href: '/brands' },
  { label: 'Phụ kiện', href: '/category/phu-kien' },
]

export function Header() {
  const { itemCount } = useCart()
  const { user, logout } = useAuth()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [query, setQuery] = useState('')
  const searchToggle = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const [suggestions, setSuggestions] = useState<{
    query: string
    products: SuggestedProduct[] | null
  }>()
  const searchTerm = query.trim()
  const matchingSuggestions =
    suggestions?.query === searchTerm ? suggestions : undefined
  const navigate = useNavigate()
  useEffect(() => {
    if (searchOpen) searchInput.current?.focus()
  }, [searchOpen])

  useEffect(() => {
    if (!searchOpen || !searchTerm) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      mockApi
        .getSearchSuggestions(searchTerm, controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) {
            setSuggestions({
              query: searchTerm,
              products: Array.isArray(data?.products) ? data.products : null,
            })
          }
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setSuggestions({ query: searchTerm, products: null })
        })
    }, 200)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [searchTerm, searchOpen])

  return (
    <header className="site-header">
      <div className="announcement">
        Miễn phí vận chuyển cho đơn từ 500.000đ
      </div>
      <div className="header-main">
        <Link className="brand" to="/" aria-label="QuangHuy Sport - Trang chủ">
          <span>QUANGHUY</span>
          <strong>SPORT</strong>
        </Link>

        <nav className="desktop-nav" aria-label="Điều hướng chính">
          {navigation.map((item) => (
            <NavLink key={item.href} to={item.href}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="header-actions">
          <button
            ref={searchToggle}
            className="icon-button"
            type="button"
            aria-label="Tìm kiếm"
            aria-expanded={searchOpen}
            aria-controls={searchOpen ? 'header-search-panel' : undefined}
            onClick={() => {
              setAccountMenuOpen(false)
              setSearchOpen((value) => !value)
            }}
          >
            <Search size={21} />
          </button>
          {user ? (
            <div className="header-account">
              <button
                type="button"
                className="account-trigger"
                onClick={() => setAccountMenuOpen((open) => !open)}
                aria-expanded={accountMenuOpen}
              >
                <ProfileAvatar name={user.name} url={user.avatarUrl} />
                <span className="account-name">{user.name}</span>
                <ChevronDown size={15} />
              </button>
              {accountMenuOpen && (
                <div className="account-dropdown">
                  <Link to="/account" onClick={() => setAccountMenuOpen(false)}>
                    Tài khoản của tôi
                  </Link>
                  <Link
                    to="/account/orders"
                    onClick={() => setAccountMenuOpen(false)}
                  >
                    Đơn hàng
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      logout()
                      setAccountMenuOpen(false)
                    }}
                  >
                    Đăng xuất
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link className="icon-button" to="/login" aria-label="Đăng nhập">
              <UserRound size={21} />
            </Link>
          )}
          <Link
            className="icon-button cart-button"
            to="/cart"
            aria-label={`Giỏ hàng, ${itemCount} sản phẩm`}
          >
            <ShoppingBag size={21} />
            {itemCount > 0 && <span className="cart-badge">{itemCount}</span>}
          </Link>
          <button
            className="icon-button menu-button"
            type="button"
            aria-label="Mở menu"
            onClick={() => setDrawerOpen(true)}
          >
            <Menu size={23} />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div
          className="header-search-panel"
          id="header-search-panel"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              setSearchOpen(false)
              searchToggle.current?.focus()
            }
          }}
        >
          <form
            className="header-search"
            role="search"
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault()
              navigate(`/search?q=${encodeURIComponent(searchTerm)}`)
              setSearchOpen(false)
            }}
          >
            <Search size={20} aria-hidden="true" />
            <input
              ref={searchInput}
              name="q"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={100}
              type="search"
              autoComplete="off"
              placeholder="Tìm giày, áo, phụ kiện..."
              aria-label="Tìm kiếm sản phẩm"
            />
            <Button size="sm" type="submit">
              Tìm
            </Button>
          </form>
          {searchTerm &&
            (matchingSuggestions?.products?.length ? (
              <ul className="header-search-results" aria-label="Gợi ý sản phẩm">
                {matchingSuggestions.products.map((product) => (
                  <li key={product.id}>
                    <Link
                      to={`/products/${product.slug}`}
                      onClick={() => setSearchOpen(false)}
                    >
                      <img
                        src={productImageUrl(product.thumbnail)}
                        width={48}
                        height={48}
                        alt=""
                        decoding="async"
                        onError={(event) => {
                          const image = event.currentTarget
                          const fallback = productImageUrl(null)
                          if (image.getAttribute('src') !== fallback)
                            image.src = fallback
                        }}
                      />
                      <span>{product.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="header-search-status" role="status">
                {!matchingSuggestions
                  ? 'Đang tìm sản phẩm…'
                  : matchingSuggestions.products === null
                    ? 'Không tải được gợi ý. Bạn vẫn có thể bấm Tìm.'
                    : 'Không tìm thấy sản phẩm phù hợp.'}
              </p>
            ))}
        </div>
      )}

      {drawerOpen && (
        <div
          className="drawer-backdrop"
          role="presentation"
          onMouseDown={() => setDrawerOpen(false)}
        >
          <aside
            className="mobile-drawer"
            aria-label="Menu di động"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <strong>MENU</strong>
              <button
                className="icon-button"
                type="button"
                aria-label="Đóng menu"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={21} />
              </button>
            </header>
            <nav>
              {navigation.map((item) => (
                <NavLink
                  key={item.href}
                  to={item.href}
                  onClick={() => setDrawerOpen(false)}
                >
                  {item.label}
                </NavLink>
              ))}
              {user ? (
                <>
                  <NavLink to="/account" onClick={() => setDrawerOpen(false)}>
                    Tài khoản của tôi
                  </NavLink>
                  <NavLink
                    to="/account/orders"
                    onClick={() => setDrawerOpen(false)}
                  >
                    Đơn hàng
                  </NavLink>
                  <button
                    type="button"
                    onClick={() => {
                      logout()
                      setDrawerOpen(false)
                    }}
                  >
                    Đăng xuất
                  </button>
                </>
              ) : (
                <NavLink to="/login" onClick={() => setDrawerOpen(false)}>
                  Đăng nhập
                </NavLink>
              )}
            </nav>
          </aside>
        </div>
      )}
    </header>
  )
}
