import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { CheckoutPage } from './CheckoutPage'
import { OrderSuccessPage } from './OrderSuccessPage'
import { CartProvider } from '../context/CartContext'
import { AuthProvider } from '../context/AuthContext'
import { OrderProvider } from '../context/OrderContext'
import { mockApi } from '../services/mockApi'
import { mockAuthenticatedCustomer } from '../test/mockAuthenticatedCustomer'

const hanoiArea = { city: 'Thành phố Hà Nội', ward: 'Phường Ba Đình' }

async function selectHanoiArea() {
  fireEvent.change(await screen.findByLabelText('Tỉnh / Thành phố'), {
    target: { value: hanoiArea.city },
  })
  fireEvent.change(screen.getByLabelText('Phường / Xã'), {
    target: { value: hanoiArea.ward },
  })
}

describe('Checkout UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
  })

  it('renders empty checkout message when cart is empty', () => {
    localStorage.setItem('qhs-cart', '[]')
    render(
      <MemoryRouter>
        <AuthProvider>
          <CartProvider>
            <OrderProvider>
              <CheckoutPage />
            </OrderProvider>
          </CartProvider>
        </AuthProvider>
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('heading', { name: 'Không có sản phẩm để thanh toán' }),
    ).toBeInTheDocument()
  })

  it.each(['SEPAY_SANDBOX', 'SEPAY_LIVE'])(
    'waits for server confirmation before showing %s as paid',
    async (paymentMethod) => {
      vi.useFakeTimers()
      try {
        const order = {
          number: 'QHS-261205-000001',
          total: '600000',
          status: 'PENDING',
          payment_method: paymentMethod,
          sepay: {
            code: 'QHS12345678',
            account_number: '0000000001',
            ...(paymentMethod === 'SEPAY_LIVE' && {
              account_holder: 'Test beneficiary',
              qr_url: 'https://vietqr.app/img?acc=0000000001',
            }),
          },
        }
        const detail = vi
          .spyOn(mockApi, 'getOrderDetail')
          .mockResolvedValueOnce({ ...order, payment_status: 'UNPAID' })
          .mockResolvedValueOnce({ ...order, payment_status: 'PAID' })
        await act(async () => {
          render(
            <MemoryRouter initialEntries={['/order-success?order=order-id']}>
              <OrderSuccessPage />
            </MemoryRouter>,
          )
        })
        expect(
          screen.getByRole('heading', { name: 'Chờ thanh toán SePay' }),
        ).toBeVisible()
        expect(screen.getByText(order.sepay.code)).toBeVisible()
        if (paymentMethod === 'SEPAY_LIVE') {
          expect(
            screen.getByRole('img', { name: 'Mã VietQR thanh toán đơn hàng' }),
          ).toBeVisible()
          expect(screen.getByText('Test beneficiary')).toBeVisible()
        }
        await act(async () => {
          await vi.advanceTimersByTimeAsync(3000)
        })
        expect(
          screen.getByRole('heading', { name: 'Đã thanh toán' }),
        ).toBeVisible()
        expect(detail).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it('successfully creates order via API and navigates to success page', async () => {
    mockAuthenticatedCustomer({
      id: 'test-user',
      name: '',
      email: '',
      phone: '',
      addresses: [],
    })
    vi.spyOn(mockApi, 'getCart').mockResolvedValue({
      items: [
        {
          id: 'line-uuid',
          variant_id: 'variant-1',
          sku: 'TEST-41',
          product_name: 'Sample',
          size: '41',
          color: 'Black',
          qty: 1,
          unit_price: '600000',
          stock_qty: 3,
          is_available: true,
        },
      ],
    })
    vi.spyOn(mockApi, 'quoteCheckout').mockResolvedValue({
      subtotal: '600000',
      shipping: '0',
      discount: '0',
      total: '600000',
      quote_token: 'signed-quote',
    })

    const checkout = vi
      .spyOn(mockApi, 'checkout')
      .mockRejectedValueOnce(new TypeError('Mất kết nối sau khi gửi đơn'))
      .mockResolvedValue({
        id: 'ord-12345',
        number: 'QHS-261121-000001',
        status: 'PENDING',
        total: '3890000',
      })

    vi.spyOn(mockApi, 'getOrderDetail').mockResolvedValue({
      number: 'QHS-261121-000001',
      total: '3890000',
    })

    render(
      <MemoryRouter initialEntries={['/checkout']}>
        <AuthProvider>
          <CartProvider>
            <OrderProvider>
              <Routes>
                <Route path="/checkout" element={<CheckoutPage />} />
                <Route path="/order-success" element={<OrderSuccessPage />} />
              </Routes>
            </OrderProvider>
          </CartProvider>
        </AuthProvider>
      </MemoryRouter>,
    )

    // Fill form
    fireEvent.change(await screen.findByPlaceholderText('Nguyễn Văn A'), {
      target: { value: 'Nguyễn Văn A' },
    })
    fireEvent.change(screen.getByPlaceholderText('0900000000'), {
      target: { value: '0901234567' },
    })
    fireEvent.change(screen.getByPlaceholderText('email@example.com'), {
      target: { value: 'a@example.com' },
    })
    fireEvent.change(screen.getByPlaceholderText('Số nhà, tên đường'), {
      target: { value: '123 Test Street' },
    })
    await selectHanoiArea()

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Đặt hàng ngay' }),
      ).toBeEnabled(),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Đặt hàng ngay' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Mất kết nối sau khi gửi đơn',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Đặt hàng ngay' }))
    expect(checkout.mock.calls[1]).toEqual(checkout.mock.calls[0])

    await waitFor(() => {
      expect(mockApi.checkout).toHaveBeenCalled()
      expect(screen.getByTestId('order-number')).toHaveTextContent(
        'QHS-261121-000001',
      )
    })
  })

  it('displays transparent error message when checkout fails', async () => {
    mockAuthenticatedCustomer({
      id: 'test-user',
      name: '',
      email: '',
      phone: '',
      addresses: [],
    })
    vi.spyOn(mockApi, 'getCart').mockResolvedValue({
      items: [
        {
          id: 'line-uuid',
          variant_id: 'variant-1',
          sku: 'TEST-41',
          product_name: 'Sample',
          size: '41',
          color: 'Black',
          qty: 1,
          unit_price: '600000',
          stock_qty: 3,
          is_available: true,
        },
      ],
    })
    vi.spyOn(mockApi, 'quoteCheckout').mockResolvedValue({
      subtotal: '600000',
      shipping: '0',
      discount: '0',
      total: '600000',
      quote_token: 'signed-quote',
    })

    vi.spyOn(mockApi, 'checkout').mockRejectedValue(
      new Error('Sản phẩm không đủ tồn kho.'),
    )

    render(
      <MemoryRouter initialEntries={['/checkout']}>
        <AuthProvider>
          <CartProvider>
            <OrderProvider>
              <Routes>
                <Route path="/checkout" element={<CheckoutPage />} />
                <Route path="/order-success" element={<OrderSuccessPage />} />
              </Routes>
            </OrderProvider>
          </CartProvider>
        </AuthProvider>
      </MemoryRouter>,
    )

    fireEvent.change(await screen.findByPlaceholderText('Nguyễn Văn A'), {
      target: { value: 'Nguyễn Văn A' },
    })
    fireEvent.change(screen.getByPlaceholderText('0900000000'), {
      target: { value: '0901234567' },
    })
    fireEvent.change(screen.getByPlaceholderText('email@example.com'), {
      target: { value: 'a@example.com' },
    })
    fireEvent.change(screen.getByPlaceholderText('Số nhà, tên đường'), {
      target: { value: '123 Test Street' },
    })
    await selectHanoiArea()

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Đặt hàng ngay' }),
      ).toBeEnabled(),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Đặt hàng ngay' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Sản phẩm không đủ tồn kho.',
      )
    })
  })

  it('quotes and submits only the selected variant for Mua ngay', async () => {
    mockAuthenticatedCustomer({
      id: 'buyer',
      name: 'Buyer',
      email: 'buyer@example.com',
      phone: '0900000000',
      addresses: [
        {
          id: 'address',
          receiver: 'Buyer',
          phone: '0900000000',
          address: '123 Test',
          area: hanoiArea,
          isDefault: true,
        },
      ],
    })
    vi.spyOn(mockApi, 'getCatalogProduct').mockResolvedValue({
      id: 'product-1',
      slug: 'test-kit',
      name: 'Áo tập',
      brand: 'Test',
      category: 'Quần áo',
      description: '',
      originalPrice: 500000,
      salePrice: 500000,
      rating: 0,
      reviewCount: 0,
      images: [],
      badge: '',
      image: '/test.webp',
      variants: [{ id: 'direct-variant', color: 'Đen', size: 'L', stock: 4 }],
    })
    vi.spyOn(mockApi, 'getCart').mockResolvedValue({ items: [] })
    const quote = vi.spyOn(mockApi, 'quoteCheckout').mockResolvedValue({
      subtotal: '1000000',
      discount: '0',
      shipping: '0',
      total: '1000000',
      quote_token: 'signed-token',
    })
    const checkout = vi
      .spyOn(mockApi, 'checkout')
      .mockResolvedValue({ id: 'order-1', number: 'QHS-1' })
    render(
      <MemoryRouter
        initialEntries={[
          '/checkout?product=test-kit&variant=direct-variant&qty=2',
        ]}
      >
        <AuthProvider>
          <CartProvider>
            <Routes>
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/order-success" element={<p>Đã đặt hàng</p>} />
            </Routes>
          </CartProvider>
        </AuthProvider>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Đen / L × 2')).toBeInTheDocument()
    const submit = screen.getByRole('button', { name: 'Đặt hàng ngay' })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    expect(await screen.findByText('Đã đặt hàng')).toBeInTheDocument()
    expect(quote).toHaveBeenCalledWith('', {
      variant_id: 'direct-variant',
      qty: 2,
    })
    expect(checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_method: 'COD',
        quote_token: 'signed-token',
        direct_item: { variant_id: 'direct-variant', qty: 2 },
        address_snapshot: expect.objectContaining({ area: hanoiArea }),
      }),
      expect.any(String),
    )
  })
})
