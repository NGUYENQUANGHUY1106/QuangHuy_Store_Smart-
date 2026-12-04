import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../components/Button'
import { BrandLogo } from '../components/BrandLogo'
import { useAuth } from '../context/AuthContext'

export function AdminLoginPage() {
  const navigate = useNavigate()
  const { login } = useAuth()
  const [submitting, setSubmitting] = useState(false)
  const pending = useRef(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!email.trim() || password.length < 6) {
      setError('Vui lòng nhập email và mật khẩu tối thiểu 6 ký tự.')
      return
    }
    if (pending.current) return
    pending.current = true
    setSubmitting(true)
    setError('')
    try {
      const user = await login(email.trim(), password)
      if (user) {
        navigate(user.role === 'ADMIN' ? '/admin' : '/', { replace: true })
      } else {
        setError('Email hoặc mật khẩu không đúng.')
      }
    } catch {
      setError('Không thể xác thực quyền quản trị.')
    } finally {
      pending.current = false
      setSubmitting(false)
    }
  }
  return (
    <div className="admin-login-page">
      <form className="admin-login-card" onSubmit={submit}>
        <div className="brand admin-brand">
          <BrandLogo />
        </div>
        <p className="admin-eyebrow">Cổng quản trị</p>
        <h1>Đăng nhập quản trị</h1>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <label>
          Email
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label>
          Mật khẩu
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <Button type="submit" disabled={submitting}>
          {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
        </Button>
        <Link className="auth-link" to="/">
          Về cửa hàng
        </Link>
      </form>
    </div>
  )
}
