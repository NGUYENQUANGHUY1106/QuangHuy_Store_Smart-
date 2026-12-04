import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { mockApi, productImageUrl } from '../services/mockApi'
import { formatVnd } from '../utils/format'
import { randomUuid } from '../utils/randomUuid'
import { Button } from './Button'
import type { AssistantCard, AssistantVariant } from './ShoppingAssistant'

type Props = {
  card: AssistantCard
  variant: AssistantVariant
  quantity: number
  conversation: string
  onCancel: () => void
}
type Quote = {
  subtotal: string
  discount: string
  shipping: string
  total: string
  quote_token: string
}

export function AssistantCheckout({
  card,
  variant,
  quantity,
  conversation,
  onCancel,
}: Props) {
  const { user } = useAuth()
  const saved =
    user?.addresses.find((item) => item.isDefault) ?? user?.addresses[0]
  const [address, setAddress] = useState({
    receiver: saved?.receiver ?? user?.fullName ?? user?.name ?? '',
    phone: saved?.phone ?? user?.phone ?? '',
    street: saved?.address ?? '',
    note: '',
  })
  const [voucher, setVoucher] = useState('')
  const [quote, setQuote] = useState<Quote>()
  const [order, setOrder] = useState<{ id: string; number: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const intent = useRef({ body: '', key: '' })
  const direct = { variant_id: variant.id, qty: quantity }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || !user || order) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      if (!quote) {
        setQuote(await mockApi.quoteCheckout(voucher.trim(), direct))
        return
      }
      const payload = {
        assistant_conversation: conversation,
        payment_method: 'COD',
        direct_item: direct,
        voucher_code: voucher.trim(),
        quote_token: quote.quote_token,
        address_snapshot: { ...address, email: user.email },
      }
      const body = JSON.stringify(payload)
      if (intent.current.body !== body)
        intent.current = { body, key: randomUuid() }
      setOrder(await mockApi.checkout(payload, intent.current.key))
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Chưa thể xử lý đơn hàng.',
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  if (order)
    return (
      <section className="assistant-message" role="status">
        Đặt hàng thành công! Mã đơn{' '}
        <Link to={`/account/orders/${encodeURIComponent(order.id)}`}>
          {order.number}
        </Link>
        .{' '}
        <Button type="button" variant="secondary" onClick={onCancel}>
          Xong
        </Button>
      </section>
    )
  return (
    <form
      className="assistant-checkout"
      onSubmit={(event) => void submit(event)}
    >
      <strong>Đặt hàng · Thanh toán khi nhận hàng</strong>
      <div className="assistant-selection">
        <img
          src={productImageUrl(variant.thumbnail ?? card.thumbnail)}
          alt=""
        />
        <p>
          {card.name}
          <br />
          {variant.color} / {variant.size} × {quantity}
          <br />
          {formatVnd(Number(variant.unit_price))} / sản phẩm
        </p>
      </div>
      {!quote ? (
        <>
          {user && user.addresses.length > 1 && (
            <label>
              Địa chỉ đã lưu
              <select
                defaultValue={saved?.id}
                onChange={(event) => {
                  const next = user.addresses.find(
                    (item) => item.id === event.target.value,
                  )
                  if (next)
                    setAddress({
                      ...address,
                      receiver: next.receiver,
                      phone: next.phone,
                      street: next.address,
                    })
                }}
              >
                {user.addresses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.address}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Người nhận{' '}
            <input
              required
              maxLength={100}
              value={address.receiver}
              autoComplete="name"
              onChange={(event) =>
                setAddress({ ...address, receiver: event.target.value })
              }
            />
          </label>
          <label>
            Số điện thoại{' '}
            <input
              required
              type="tel"
              maxLength={20}
              value={address.phone}
              autoComplete="tel"
              onChange={(event) =>
                setAddress({ ...address, phone: event.target.value })
              }
            />
          </label>
          <label>
            Địa chỉ giao{' '}
            <input
              required
              maxLength={255}
              value={address.street}
              autoComplete="street-address"
              onChange={(event) =>
                setAddress({ ...address, street: event.target.value })
              }
            />
          </label>
          <label>
            Ghi chú đơn hàng{' '}
            <textarea
              maxLength={400}
              value={address.note}
              onChange={(event) =>
                setAddress({ ...address, note: event.target.value })
              }
            />
          </label>
          <label>
            Mã giảm giá{' '}
            <input
              maxLength={60}
              value={voucher}
              onChange={(event) => setVoucher(event.target.value)}
            />
          </label>
        </>
      ) : (
        <>
          <p>
            {address.receiver} · {address.phone}
            <br />
            {address.street}
            {address.note && (
              <>
                <br />
                {address.note}
              </>
            )}
          </p>
          <dl>
            {(
              [
                ['Tiền hàng', quote.subtotal],
                ['Giảm giá', quote.discount],
                ['Vận chuyển', quote.shipping],
                ['Tổng thanh toán COD', quote.total],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{formatVnd(Number(value))}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {error && (
        <p role="alert" className="assistant-error">
          {error}
        </p>
      )}
      <div className="assistant-controls">
        <Button type="submit" disabled={busy}>
          {busy ? 'Đang xử lý…' : quote ? 'Xác nhận đặt hàng' : 'Lấy báo giá'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={quote ? () => setQuote(undefined) : onCancel}
        >
          {quote ? 'Sửa thông tin / báo giá lại' : 'Đóng đặt hàng'}
        </Button>
      </div>
    </form>
  )
}
