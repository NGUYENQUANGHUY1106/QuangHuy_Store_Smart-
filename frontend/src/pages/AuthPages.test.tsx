import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { LoginPage, RegisterPage } from './AuthPages'
import { AdminLoginPage } from './AdminLoginPage'
import { AdminLayout } from '../layouts/AdminLayout'
import { AuthProvider } from '../context/AuthContext'
import { mockApi } from '../services/mockApi'

describe('AuthPages UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
  })

  it('preserves the mobile destination and sends only display state after login', async () => {
    const agent = vi
      .spyOn(window.navigator, 'userAgent', 'get')
      .mockReturnValue('iPhone QuangHuySportMobile')
    const postMessage = vi.fn()
    Object.defineProperty(window, 'ReactNativeWebView', {
      configurable: true,
      value: { postMessage },
    })
    const login = vi.spyOn(mockApi, 'login').mockResolvedValue({
      access: 'test-access',
      refresh: 'test-refresh',
      user: {
        id: 'user-1',
        email: 'test@example.com',
        display_name: 'Quang Huy',
        role: 'CUSTOMER',
      },
    })
    vi.spyOn(mockApi, 'getAddresses').mockResolvedValue([])

    try {
      render(
        <MemoryRouter
          initialEntries={[
            { pathname: '/login', state: { returnTo: '/account/orders' } },
          ]}
        >
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/account/orders"
                element={<h1>Đơn hàng của tôi</h1>}
              />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      )
      fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), {
        target: { value: 'test@example.com' },
      })
      fireEvent.change(screen.getByPlaceholderText('Ít nhất 6 ký tự'), {
        target: { value: 'password123' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))
      expect(
        await screen.findByRole('heading', { name: 'Đơn hàng của tôi' }),
      ).toBeInTheDocument()
      expect(login).toHaveBeenCalledWith('test@example.com', 'password123')
      expect(postMessage).toHaveBeenLastCalledWith(
        JSON.stringify({
          type: 'qhs.session',
          user: { name: 'Quang Huy', admin: false },
        }),
      )
    } finally {
      agent.mockRestore()
      Reflect.deleteProperty(window, 'ReactNativeWebView')
    }
  })

  it('renders login form and shows error for invalid email', async () => {
    const { container } = render(
      <MemoryRouter>
        <AuthProvider>
          <LoginPage />
        </AuthProvider>
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('heading', { name: /Đăng nhập/i }),
    ).toBeInTheDocument()
    const emailInput = screen.getByPlaceholderText('huy@example.com')
    const passwordInput = screen.getByPlaceholderText('Ít nhất 6 ký tự')
    const form = container.querySelector('form')!

    fireEvent.change(emailInput, { target: { value: 'not-an-email' } })
    fireEvent.change(passwordInput, { target: { value: '123456' } })
    fireEvent.submit(form)

    expect(await screen.findByText('Email không hợp lệ.')).toBeInTheDocument()
  })

  it('shows error when login API fails', async () => {
    vi.spyOn(mockApi, 'login').mockRejectedValue(
      new Error('invalid_credentials'),
    )

    const { container } = render(
      <MemoryRouter>
        <AuthProvider>
          <LoginPage />
        </AuthProvider>
      </MemoryRouter>,
    )

    const emailInput = screen.getByPlaceholderText('huy@example.com')
    const passwordInput = screen.getByPlaceholderText('Ít nhất 6 ký tự')
    const form = container.querySelector('form')!

    fireEvent.change(emailInput, { target: { value: 'test@example.com' } })
    fireEvent.change(passwordInput, { target: { value: 'wrongpassword' } })
    fireEvent.submit(form)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('sends one login request and returns customers to the homepage', async () => {
    let finish!: (response: unknown) => void
    const login = vi.spyOn(mockApi, 'login').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    vi.spyOn(mockApi, 'getAddresses').mockResolvedValue([])
    const { container } = render(
      <MemoryRouter initialEntries={['/login?next=https://outside.example']}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<h1>Trang chủ cửa hàng</h1>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), {
      target: { value: 'test@example.com' },
    })
    fireEvent.change(screen.getByPlaceholderText('Ít nhất 6 ký tự'), {
      target: { value: 'password123' },
    })
    const form = container.querySelector('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(login).toHaveBeenCalledTimes(1)
    expect(
      screen.getByRole('button', { name: 'Đang đăng nhập...' }),
    ).toBeDisabled()
    finish({
      access: 'test-access',
      refresh: 'test-refresh',
      user: { id: 'user-1', email: 'test@example.com', role: 'CUSTOMER' },
    })
    expect(
      await screen.findByRole('heading', { name: 'Trang chủ cửa hàng' }),
    ).toBeInTheDocument()
  })

  it.each([
    ['ADMIN', 'Bảng quản trị'],
    ['CUSTOMER', 'Trang chủ cửa hàng'],
  ])('routes the admin login by the Django role %s', async (role, page) => {
    vi.spyOn(mockApi, 'login').mockResolvedValue({
      access: 'test-access',
      refresh: 'test-refresh',
      user: { id: 'user-1', email: 'test@example.com', role },
    })
    vi.spyOn(mockApi, 'getAddresses').mockResolvedValue([])
    const getMe = vi.spyOn(mockApi, 'getMe')
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/admin/login" element={<AdminLoginPage />} />
            <Route path="/admin" element={<h1>Bảng quản trị</h1>} />
            <Route path="/" element={<h1>Trang chủ cửa hàng</h1>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    )
    fireEvent.click(
      screen.getByRole('link', { name: 'Đăng nhập với quyền Admin' }),
    )
    expect(
      screen.getByRole('heading', { name: 'Đăng nhập quản trị' }),
    ).toBeVisible()
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'test@example.com' },
    })
    fireEvent.change(screen.getByLabelText('Mật khẩu'), {
      target: { value: 'password123' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))
    expect(await screen.findByRole('heading', { name: page })).toBeVisible()
    expect(getMe).not.toHaveBeenCalled()
  })

  it('verifies the existing session before mounting a direct admin route', async () => {
    sessionStorage.setItem('qhs-access-token', 'test-access')
    sessionStorage.setItem(
      'qhs-user',
      JSON.stringify({ id: 'user-1', name: 'Saved', role: 'ADMIN' }),
    )
    vi.spyOn(mockApi, 'getMe').mockResolvedValue({
      id: 'user-1',
      email: 'test@example.com',
      role: 'CUSTOMER',
    })
    vi.spyOn(mockApi, 'getAddresses').mockResolvedValue([])
    render(
      <MemoryRouter initialEntries={['/admin/orders']}>
        <AuthProvider>
          <Routes>
            <Route path="/admin" element={<AdminLayout />}>
              <Route path="orders" element={<h1>Đơn hàng quản trị</h1>} />
            </Route>
            <Route path="/" element={<h1>Trang chủ cửa hàng</h1>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    )
    expect(screen.queryByText('Đơn hàng quản trị')).not.toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { name: 'Trang chủ cửa hàng' }),
    ).toBeVisible()
  })

  it('validates password mismatch on register', async () => {
    const { container } = render(
      <MemoryRouter>
        <AuthProvider>
          <RegisterPage />
        </AuthProvider>
      </MemoryRouter>,
    )

    const nameInput = screen.getByPlaceholderText('Nguyễn Văn A')
    const emailInput = screen.getByPlaceholderText('email@example.com')
    const passInput = screen.getByPlaceholderText('Ít nhất 8 ký tự')
    const confirmInput = screen.getByPlaceholderText('Khớp với mật khẩu trên')
    const form = container.querySelector('form')!

    fireEvent.change(nameInput, { target: { value: 'Nguyễn Văn A' } })
    fireEvent.change(emailInput, { target: { value: 'a@example.com' } })
    fireEvent.change(passInput, { target: { value: 'password123' } })
    fireEvent.change(confirmInput, { target: { value: 'mismatch123' } })
    fireEvent.submit(form)

    expect(
      await screen.findByText('Mật khẩu nhập lại không khớp.'),
    ).toBeInTheDocument()
  })

  it('blocks short registration passwords and displays Django field errors', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json(
        {
          password: [
            'Mật khẩu này quá phổ biến.',
            'Mật khẩu này hoàn toàn là số.',
          ],
        },
        { status: 400 },
      ),
    )
    const { container } = render(
      <MemoryRouter>
        <AuthProvider>
          <RegisterPage />
        </AuthProvider>
      </MemoryRouter>,
    )
    const form = container.querySelector('form')!
    const password = screen.getByPlaceholderText('Ít nhất 8 ký tự')
    const confirmation = screen.getByPlaceholderText('Khớp với mật khẩu trên')
    fireEvent.change(screen.getByLabelText('Họ và tên'), {
      target: { value: 'Nguyễn Văn A' },
    })
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'a@example.com' },
    })
    fireEvent.change(password, { target: { value: '123456' } })
    fireEvent.change(confirmation, { target: { value: '123456' } })
    fireEvent.submit(form)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Mật khẩu phải có ít nhất 8 ký tự.',
    )
    expect(fetcher).not.toHaveBeenCalled()

    fireEvent.change(password, { target: { value: '12345678' } })
    fireEvent.change(confirmation, { target: { value: '12345678' } })
    fireEvent.submit(form)
    expect(
      await screen.findByText(
        'Mật khẩu này quá phổ biến. Mật khẩu này hoàn toàn là số.',
      ),
    ).toBeVisible()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})
