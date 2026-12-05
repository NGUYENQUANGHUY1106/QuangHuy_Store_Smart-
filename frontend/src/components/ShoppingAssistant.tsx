import { Bot, Minus, Send, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import { mockApi, productImageUrl } from '../services/mockApi'
import { formatVnd } from '../utils/format'
import { Button } from './Button'
import { AssistantCheckout } from './AssistantCheckout'
import './shoppingAssistant.css'

export type AssistantVariant = {
  id: string
  sku: string
  size: string
  color: string
  unit_price: string
  stock_qty: number
  thumbnail: string | null
}
export type AssistantCard = {
  id: string
  slug: string
  name: string
  brand: string
  thumbnail: string | null
  variants: AssistantVariant[]
  requested_qty?: number
}
export type AssistantMessage = {
  id: number
  role: 'customer' | 'assistant' | 'staff' | 'order' | 'action'
  text: string
  cards: AssistantCard[]
}
type CheckoutPreview = {
  confirmation: string
  recipient?: string
  phone_suffix?: string
  street?: string
  product: string
  size: string
  color: string
  quantity: number
  subtotal: string
  discount: string
  shipping: string
  total: string
}

type AssistantThread = {
  selection_card?: AssistantCard | null
  selection?: {
    slug?: string
    variant_id?: string
    quantity?: number
  } | null
  shipping_choices?: { number: number; street: string; recipient: string }[]
  cart_changed?: boolean

  checkout_preview?: CheckoutPreview | null
  id: string | null
  enabled: boolean
  ai_available?: boolean
  greeting: string
  suggestions: string[]
  messages: AssistantMessage[]
  support_requested: boolean
}

const customerPages: Record<string, { path: string; label: string }> = {
  cart: { path: '/cart', label: 'Mở giỏ hàng' },
  orders: { path: '/account/orders', label: 'Đơn hàng của tôi' },
  search: { path: '/search', label: 'Tìm sản phẩm' },
  size_guide: { path: '/size-guide', label: 'Hướng dẫn chọn size' },
  support: { path: '/support', label: 'Mở trang hỗ trợ' },
  login: { path: '/login', label: 'Đăng nhập' },
}

const greeting =
  'Xin chào! Tôi là trợ lý mua sắm của cửa hàng. Tôi có thể giúp bạn tìm sản phẩm, kiểm tra size, màu sắc, tình trạng tồn kho và đặt hàng nhanh chóng.'
const guestKey = 'qhs-assistant-guest'
type Selection = {
  card: AssistantCard
  variant: AssistantVariant
  quantity: number
}

export function ShoppingAssistant() {
  const { user } = useAuth()
  return <AssistantSession key={user?.id ?? 'guest'} signedIn={Boolean(user)} />
}

function AssistantSession({ signedIn }: { signedIn: boolean }) {
  const { refreshCart } = useCart()
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState(false)
  const [thread, setThread] = useState<AssistantThread>()
  const [message, setMessage] = useState('')
  const [allowAi, setAllowAi] = useState(false)
  const [busy, setBusy] = useState(false)
  const [busyLabel, setBusyLabel] = useState('Trợ lý đang xử lý…')
  const [error, setError] = useState('')
  const [checkout, setCheckout] = useState<Selection>()
  const [showCart, setShowCart] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLInputElement>(null)
  const pending = useRef(false)
  const id = useRef<string | null>(
    signedIn ? null : sessionStorage.getItem(guestKey),
  )
  const location = useLocation()

  useEffect(() => {
    if (!open) return
    let live = true
    async function load() {
      const requested = id.current
      try {
        const next: AssistantThread = await mockApi.assistant(requested ?? '')
        if (live && !pending.current && id.current === requested) {
          id.current = next.id
          setThread(next)
        }
      } catch (failure) {
        if (live && !pending.current && !requested)
          setError(
            failure instanceof Error
              ? failure.message
              : 'Chưa tải được hội thoại.',
          )
      }
    }
    void load()
    const timer = setInterval(() => {
      if (!pending.current && id.current) void load()
    }, 5000)
    composer.current?.focus()
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [open])

  const last = thread?.messages.at(-1)?.id
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: 'nearest' })
  }, [last, open, busy, checkout, showCart])

  async function turn(body: {
    text?: string
    product?: string
    new?: boolean
    checkout_confirmation?: string
    variant_id?: string
    quantity?: number
  }) {
    if (pending.current) return
    pending.current = true
    const words = body.text?.trim().toLocaleLowerCase('vi') ?? ''
    setBusyLabel(
      body.checkout_confirmation ||
        /^(xác nhận|lên đơn|đặt luôn|mua ngay)/.test(words)
        ? 'Đang xử lý đơn hàng…'
        : /^(thêm|bỏ).*(giỏ)/.test(words)
          ? 'Đang thêm vào giỏ hàng…'
          : body.variant_id || /(?:màu|size|tồn kho)/.test(words)
            ? 'Đang kiểm tra biến thể và tồn kho…'
            : 'Trợ lý đang xử lý…',
    )
    setBusy(true)
    setError('')
    try {
      const next: AssistantThread = await mockApi.assistant('', 'POST', {
        ...body,
        use_ai: allowAi,
        conversation: id.current,
      })
      id.current = next.id
      if (!signedIn && next.id) sessionStorage.setItem(guestKey, next.id)
      setThread(next)
      if (next.cart_changed) await refreshCart()
      if (body.text === message.trim()) setMessage('')
      if (body.new) setCheckout(undefined)
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Chưa gửi được tin nhắn.',
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <aside className="shopping-assistant" aria-label="Trợ lý mua sắm">
      {!open && (
        <button
          className="assistant-launch"
          type="button"
          onClick={() => {
            setOpened(true)
            setOpen(true)
          }}
          aria-label="Mở trợ lý mua sắm"
        >
          <Bot size={25} />
        </button>
      )}
      {opened && (
        <section
          className="assistant-panel"
          hidden={!open}
          role="dialog"
          aria-label="Trợ lý mua sắm"
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false)
          }}
        >
          <header className="assistant-header">
            <Bot size={23} />
            <div>
              <strong>Trợ lý Quang Huy Sport</strong>
              <small>
                {thread?.enabled === false
                  ? 'Tạm nghỉ'
                  : 'Trợ lý mua sắm · AI tùy chọn'}
              </small>
            </div>
            <button
              type="button"
              aria-label="Thu nhỏ trợ lý"
              onClick={() => setOpen(false)}
            >
              <Minus size={19} />
            </button>
            <button
              type="button"
              aria-label="Đóng trợ lý"
              onClick={() => setOpen(false)}
            >
              <X size={19} />
            </button>
          </header>
          <div className="assistant-messages" aria-label="Tin nhắn">
            <p className="assistant-message">{thread?.greeting ?? greeting}</p>
            {!thread?.messages.length && (
              <div className="assistant-controls">
                {thread?.suggestions.map((item) => (
                  <Button
                    key={item}
                    variant="secondary"
                    type="button"
                    disabled={busy || thread.enabled === false}
                    onClick={() => void turn({ text: item })}
                  >
                    {item}
                  </Button>
                ))}
              </div>
            )}
            {thread?.messages.map((entry) => {
              if (entry.role === 'action') {
                const selected = thread.selection
                if (
                  entry.text === 'online_checkout' &&
                  selected?.slug &&
                  selected.variant_id
                ) {
                  const params = new URLSearchParams({
                    product: selected.slug,
                    variant: selected.variant_id,
                    qty: String(selected.quantity ?? 1),
                  })
                  return (
                    <Link
                      key={entry.id}
                      to={`/checkout?${params}`}
                      onClick={() => setOpen(false)}
                    >
                      Đến trang thanh toán
                    </Link>
                  )
                }
                const page = customerPages[entry.text]
                return (
                  page && (
                    <div className="assistant-controls" key={entry.id}>
                      {page.path === '/cart' ? (
                        <Button
                          variant="secondary"
                          onClick={() => setShowCart(true)}
                        >
                          {page.label}
                        </Button>
                      ) : (
                        <Link to={page.path} onClick={() => setOpen(false)}>
                          {page.label}
                        </Link>
                      )}
                    </div>
                  )
                )
              }
              return (
                <div key={entry.id}>
                  <p className={`assistant-message assistant-${entry.role}`}>
                    {entry.role === 'staff' && <strong>Nhân viên · </strong>}
                    {entry.role === 'order' ? (
                      <>
                        Đặt hàng thành công! Mã đơn{' '}
                        <Link
                          to={`/account/orders/${encodeURIComponent(entry.text)}`}
                        >
                          {entry.text}
                        </Link>
                        .
                      </>
                    ) : entry.role === 'assistant' ? (
                      entry.text
                        .split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/)
                        .map((part, index) =>
                          part.startsWith('**') &&
                          part.endsWith('**') &&
                          part.length > 4 ? (
                            <strong key={index}>{part.slice(2, -2)}</strong>
                          ) : part.startsWith('`') &&
                            part.endsWith('`') &&
                            part.length > 2 ? (
                            <code key={index}>{part.slice(1, -1)}</code>
                          ) : (
                            part
                          ),
                        )
                    ) : (
                      entry.text
                    )}
                  </p>
                  {!!entry.cards.length && (
                    <div className="assistant-cards">
                      {entry.cards.map((card) => (
                        <ChatCard
                          key={`${card.id}:${thread.selection?.variant_id ?? ''}:${thread.selection?.quantity ?? ''}`}
                          card={
                            thread.selection_card?.slug === card.slug
                              ? thread.selection_card
                              : card
                          }
                          selected={
                            thread.selection?.slug === card.slug
                              ? thread.selection
                              : undefined
                          }
                          onVariant={(variant_id, quantity) =>
                            void turn({
                              product: card.slug,
                              variant_id,
                              quantity,
                            })
                          }
                          busy={busy}
                          onPick={
                            entry.cards.length > 1
                              ? () => void turn({ product: card.slug })
                              : undefined
                          }
                          onBuy={setCheckout}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
            {thread?.shipping_choices?.map(({ number, recipient, street }) => (
              <Button
                variant="secondary"
                key={number}
                disabled={busy}
                onClick={() => void turn({ text: String(number) })}
              >
                {number}. {recipient} · {street}
              </Button>
            ))}
            {thread?.checkout_preview && !checkout && (
              <section
                className="assistant-checkout"
                aria-label="Xem trước đơn COD"
              >
                <strong>Xem trước đơn COD</strong>
                {thread.checkout_preview.street && (
                  <p>
                    Giao cho {thread.checkout_preview.recipient} ·{' '}
                    {thread.checkout_preview.street} · •••
                    {thread.checkout_preview.phone_suffix}
                  </p>
                )}
                <p>
                  {thread.checkout_preview.product} ·{' '}
                  {thread.checkout_preview.color} /{' '}
                  {thread.checkout_preview.size} ×{' '}
                  {thread.checkout_preview.quantity}
                </p>
                <p>
                  Tiền hàng{' '}
                  {formatVnd(Number(thread.checkout_preview.subtotal))} · Giảm{' '}
                  {formatVnd(Number(thread.checkout_preview.discount))}
                </p>
                <p>
                  Vận chuyển{' '}
                  {formatVnd(Number(thread.checkout_preview.shipping))} · Tổng{' '}
                  {formatVnd(Number(thread.checkout_preview.total))}
                </p>
                <div className="assistant-controls">
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void turn({
                        text: 'Xác nhận đặt hàng',
                        checkout_confirmation:
                          thread.checkout_preview?.confirmation,
                      })
                    }
                  >
                    Xác nhận đặt hàng
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void turn({ text: 'Đổi địa chỉ' })}
                  >
                    Đổi địa chỉ
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void turn({ text: 'Hủy đặt hàng' })}
                  >
                    Hủy bản nháp
                  </Button>
                </div>
              </section>
            )}
            {checkout &&
              (signedIn && thread?.id ? (
                <AssistantCheckout
                  key={`${thread.id}:${checkout.variant.id}:${checkout.quantity}`}
                  {...checkout}
                  conversation={thread.id}
                  onCancel={() => setCheckout(undefined)}
                />
              ) : (
                <p className="assistant-message">
                  <Link
                    to="/login"
                    state={{
                      returnTo: `${location.pathname}${location.search}`,
                    }}
                  >
                    Đăng nhập
                  </Link>{' '}
                  để đặt hàng, hoặc thêm sản phẩm vào giỏ trước.
                </p>
              ))}
            {busy && (
              <p role="status" className="assistant-typing">
                {busyLabel}
              </p>
            )}
            {showCart && <AssistantCart />}
            <div ref={end} />
          </div>
          {error && (
            <p className="assistant-error" role="alert">
              {error}
            </p>
          )}
          <div className="assistant-controls assistant-toolbar">
            <button
              type="button"
              aria-expanded={showCart}
              onClick={() => setShowCart(!showCart)}
            >
              Giỏ hàng
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void turn({ new: true })}
            >
              Hội thoại mới
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void turn({ text: 'Gặp nhân viên' })}
            >
              Gặp nhân viên
            </button>
            {thread?.ai_available !== false && (
              <label>
                <input
                  type="checkbox"
                  checked={allowAi}
                  onChange={(event) => setAllowAi(event.target.checked)}
                />{' '}
                Dùng AI để tư vấn
              </label>
            )}
          </div>
          <form
            className="assistant-composer"
            onSubmit={(event: FormEvent) => {
              event.preventDefault()
              if (message.trim()) void turn({ text: message.trim() })
            }}
          >
            <input
              ref={composer}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={480}
              aria-label="Tin nhắn cho trợ lý"
              placeholder="Hỏi về giày hoặc nhắn để đặt hàng…"
            />
            <button
              type="submit"
              aria-label="Gửi tin nhắn"
              disabled={busy || !message.trim() || thread?.enabled === false}
            >
              <Send size={18} />
            </button>
          </form>
        </section>
      )}
    </aside>
  )
}

function AssistantCart() {
  const { items, busy, updateQuantity, removeItem } = useCart()
  const [notice, setNotice] = useState('')
  async function change(action: () => Promise<void>) {
    setNotice('')
    try {
      await action()
    } catch (failure) {
      setNotice(
        failure instanceof Error ? failure.message : 'Chưa cập nhật được giỏ.',
      )
    }
  }

  return (
    <section className="assistant-checkout" aria-label="Giỏ hàng trong trợ lý">
      <strong>Giỏ hàng</strong>
      {!items.length && <p>Giỏ hàng đang trống.</p>}
      {items.map((item) => (
        <div key={item.sku}>
          <p>
            {item.product.name} · {item.variant.color} / {item.variant.size} ×{' '}
            {item.quantity}
          </p>
          <div className="assistant-controls">
            <Button
              type="button"
              variant="secondary"
              disabled={busy || item.quantity <= 1}
              onClick={() =>
                void change(() => updateQuantity(item.sku, item.quantity - 1))
              }
            >
              Giảm
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy || item.quantity >= item.variant.stock}
              onClick={() =>
                void change(() => updateQuantity(item.sku, item.quantity + 1))
              }
            >
              Tăng
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void change(() => removeItem(item.sku))}
            >
              Xóa
            </Button>
          </div>
        </div>
      ))}
      {notice && <p role="alert">{notice}</p>}
      <Link to="/cart">Mở trang giỏ hàng</Link>
    </section>
  )
}

function ChatCard({
  card,
  onPick,
  onBuy,
  selected,
  onVariant,
  busy,
}: {
  card: AssistantCard
  onPick?: () => void
  onBuy: (selection: Selection) => void
  selected?: AssistantThread['selection']
  onVariant: (id: string, quantity?: number) => void
  busy: boolean
}) {
  const { addItem } = useCart()
  const [choice, setChoice] = useState(
    card.variants.some((item) => item.id === selected?.variant_id)
      ? (selected?.variant_id ?? '')
      : card.variants.length === 1
        ? card.variants[0].id
        : '',
  )
  const [quantity, setQuantity] = useState(
    selected?.quantity ?? card.requested_qty ?? 1,
  )
  const [message, setMessage] = useState('')
  const [adding, setAdding] = useState(false)
  const variant = card.variants.find((item) => item.id === choice)
  const valid =
    Number.isInteger(quantity) &&
    quantity > 0 &&
    Boolean(variant && quantity <= variant.stock_qty)
  async function add() {
    if (!variant || !valid || adding) return
    setAdding(true)
    try {
      const product = await mockApi.getCatalogProduct(card.slug)
      const current = product?.variants?.find(
        (item: { id?: string }) => item.id === variant.id,
      )
      if (!current || current.stock < quantity)
        throw new Error('Tồn kho đã thay đổi. Bạn chọn lại số lượng nhé.')
      await addItem(product, current, quantity)
      setMessage('Đã thêm vào giỏ hàng.')
    } catch (failure) {
      setMessage(
        failure instanceof Error ? failure.message : 'Chưa thêm được vào giỏ.',
      )
    } finally {
      setAdding(false)
    }
  }
  return (
    <article className="assistant-card">
      <img
        src={productImageUrl(variant?.thumbnail ?? card.thumbnail)}
        alt=""
        loading="lazy"
      />
      <small>{card.brand}</small>
      <strong>{card.name}</strong>
      {onPick ? (
        <Button type="button" variant="secondary" onClick={onPick}>
          Chọn mẫu này
        </Button>
      ) : card.variants.length ? (
        <>
          {variant && <strong>{formatVnd(Number(variant.unit_price))}</strong>}
          <label>
            Màu / Size
            <select
              value={choice}
              disabled={busy}
              onChange={(event) => {
                const next = event.target.value
                setChoice(next)
                if (next) onVariant(next, quantity > 0 ? quantity : undefined)
              }}
            >
              <option value="" disabled>
                Chọn màu và size
              </option>
              {card.variants.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.color} / {item.size}
                </option>
              ))}
            </select>
          </label>
          <label>
            Số lượng{' '}
            <input
              type="number"
              min={1}
              max={variant?.stock_qty}
              value={quantity}
              onChange={(event) => setQuantity(Number(event.target.value))}
              onBlur={() => {
                if (variant && valid && quantity !== selected?.quantity)
                  onVariant(variant.id, quantity)
              }}
            />
          </label>
          {variant && <small>Còn {variant.stock_qty} sản phẩm</small>}
          {variant && !valid && (
            <small>Chọn số lượng từ 1 đến {variant.stock_qty}.</small>
          )}
          <div className="assistant-controls">
            <Button
              type="button"
              variant="secondary"
              disabled={!valid || adding}
              onClick={() => void add()}
            >
              Thêm giỏ
            </Button>
            <Button
              type="button"
              disabled={!valid}
              onClick={() => {
                if (variant) onBuy({ card, variant, quantity })
              }}
            >
              Mua ngay
            </Button>
          </div>
        </>
      ) : (
        <small>Không có biến thể phù hợp còn hàng.</small>
      )}
      {message && <small role="status">{message}</small>}
      <Link to={`/products/${encodeURIComponent(card.slug)}`}>
        Xem chi tiết
      </Link>
    </article>
  )
}
