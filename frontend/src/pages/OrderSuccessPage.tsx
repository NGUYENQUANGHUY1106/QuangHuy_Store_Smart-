import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '../components/Button'
import { mockApi } from '../services/mockApi'
import { formatVnd } from '../utils/format'

export function OrderSuccessPage() {
  const [params] = useSearchParams()
  const id = params.get('order')
  const [result, setResult] = useState<{
    id: string
    number?: string
    total?: number
    sepay?: {
      code: string
      accountNumber: string
      live: boolean
      accountHolder?: string
      qrUrl?: string
      paid: boolean
      cancelled: boolean
    }
  }>()
  const [pollError, setPollError] = useState(false)

  useEffect(() => {
    if (!id) return
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    async function loadOrder(orderId: string, polling = false) {
      try {
        const order = await mockApi.getOrderDetail(orderId)
        if (!active) return
        const total = Number(order?.total)
        if (typeof order?.number !== 'string' || !Number.isFinite(total)) {
          throw new Error('Đơn hàng không hợp lệ.')
        }
        const sepay =
          (order.payment_method === 'SEPAY_SANDBOX' ||
            order.payment_method === 'SEPAY_LIVE') &&
          typeof order.sepay?.code === 'string' &&
          typeof order.sepay?.account_number === 'string'
            ? {
                code: order.sepay.code,
                accountNumber: order.sepay.account_number,
                live: order.payment_method === 'SEPAY_LIVE',
                accountHolder:
                  typeof order.sepay.account_holder === 'string'
                    ? order.sepay.account_holder
                    : undefined,
                qrUrl:
                  typeof order.sepay.qr_url === 'string' &&
                  order.sepay.qr_url.startsWith('https://vietqr.app/img?')
                    ? order.sepay.qr_url
                    : undefined,
                paid: order.payment_status === 'PAID',
                cancelled: order.status === 'CANCELLED',
              }
            : undefined
        setPollError(false)
        setResult({ id: orderId, number: order.number, total, sepay })
        if (sepay && !sepay.paid && !sepay.cancelled) {
          timer = setTimeout(() => void loadOrder(orderId, true), 3000)
        }
      } catch {
        if (!active) return
        if (!polling) {
          setResult({ id: orderId })
          return
        }
        setPollError(true)
        timer = setTimeout(() => void loadOrder(orderId, true), 8000)
      }
    }
    void loadOrder(id)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [id])

  if (!id || (result?.id === id && !result.number)) {
    return (
      <section className="order-success-page">
        <p role="alert">Không thể xác nhận đơn hàng.</p>
        <Link to="/account/orders">Xem đơn hàng của tôi</Link>
      </section>
    )
  }
  if (result?.id !== id) return <p role="status">Đang xác nhận đơn hàng…</p>

  if (result.sepay) {
    const { sepay } = result
    return (
      <section className="order-success-page">
        <h1 aria-live="polite">
          {sepay.paid
            ? 'Đã thanh toán'
            : sepay.cancelled
              ? 'Đơn hàng đã hủy'
              : 'Chờ thanh toán SePay'}
        </h1>
        <p>
          Đơn hàng <strong>{result.number}</strong> ·{' '}
          {formatVnd(result.total ?? 0)}
        </p>
        {!sepay.paid && !sepay.cancelled && (
          <>
            {sepay.live ? (
              <>
                <p>
                  Quét mã VietQR hoặc chuyển khoản đúng số tiền và nội dung bên
                  dưới.
                </p>
                {sepay.qrUrl && (
                  <img
                    src={sepay.qrUrl}
                    alt="Mã VietQR thanh toán đơn hàng"
                    width={250}
                    style={{ maxWidth: '100%' }}
                    referrerPolicy="no-referrer"
                  />
                )}
                <p>
                  MBBank · <strong>{sepay.accountHolder}</strong>
                </p>
              </>
            ) : (
              <p>
                SePay Test mode · Dùng mục Mô phỏng giao dịch, không chuyển tiền
                thật.
              </p>
            )}
            <p>
              {sepay.live ? 'Số tài khoản' : 'Tài khoản thử nghiệm'}{' '}
              <strong>{sepay.accountNumber}</strong>
            </p>
            <p>
              {sepay.live ? 'Nội dung chuyển khoản' : 'Mã thanh toán'}{' '}
              <strong>{sepay.code}</strong>
            </p>
            <p role="status">
              {pollError
                ? 'Mất kết nối. Đang thử kiểm tra lại…'
                : 'Đang chờ SePay xác nhận giao dịch…'}
            </p>
          </>
        )}
        <Link to={`/account/orders/${encodeURIComponent(id)}`}>
          Xem chi tiết đơn hàng
        </Link>
      </section>
    )
  }

  return (
    <section className="order-success-page">
      <div className="success-icon">
        <Check size={42} />
      </div>
      <p className="eyebrow">Đặt hàng thành công</p>
      <h1>Cảm ơn bạn đã mua sắm</h1>
      <p>
        Mã đơn hàng: <strong data-testid="order-number">{result.number}</strong>
      </p>
      <p>Tổng đơn hàng {formatVnd(result.total ?? 0)}</p>
      <div className="hero-actions">
        <Link to="/account/orders">
          <Button>Xem đơn hàng</Button>
        </Link>
        <Link to="/search">
          <Button variant="secondary">Tiếp tục mua sắm</Button>
        </Link>
      </div>
    </section>
  )
}
