import { useEffect, useState } from 'react'
import { mockApi } from '../services/mockApi'
import { Button } from '../components/Button'
import type { AssistantMessage } from '../components/ShoppingAssistant'
import { formatChatTime } from '../utils/format'

type Conversation = {
  id: string
  owner__email: string | null
  support_requested: boolean
  updated_at: string
}
type Settings = {
  enabled: boolean
  greeting: string
  suggestions: string[]
  policies: string
}
type ProviderUsage = {
  requests: number
  errors: number
  quota: number
  timeout: number
  input: number
  output: number
  estimated_usd?: string
  ms: number
}

type Usage = {
  unavailable?: boolean
  shared?: boolean
  turns?: {
    messages: number
    local: number
    ai: number
    fallback: number
    cache_hits: number
    limited: number
    confirmations: number
    orders: number
    ms: number
  }
  providers?: Record<string, ProviderUsage>
}

type Overview = Settings & {
  ai_usage?: Usage
  total: number
  orders: number
  unresolved: number
  conversations: Conversation[]
}

export function AdminAssistantPage() {
  const [data, setData] = useState<Overview>()
  const [config, setConfig] = useState<Settings>()
  const [questions, setQuestions] = useState('')
  const [selected, setSelected] = useState('')
  const [messages, setMessages] = useState<AssistantMessage[]>([])
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const next: Overview = await mockApi.adminAssistant()
        if (active) setData(next)
      } catch (failure) {
        if (active)
          setError(String(failure instanceof Error ? failure.message : failure))
      }
    }
    void load()
    const timer = setInterval(() => void load(), 8000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (!selected) return
    let active = true
    async function load() {
      try {
        const next = await mockApi.adminAssistant(`/${selected}`)
        if (active) setMessages(next.messages)
      } catch (failure) {
        if (active)
          setError(String(failure instanceof Error ? failure.message : failure))
      }
    }
    void load()
    const timer = setInterval(() => void load(), 5000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [selected])

  async function submit(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Không thể cập nhật.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="admin-page">
      <h1>Trợ lý mua sắm</h1>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Đang tải…</p>}
      {data && (
        <>
          <div className="assistant-controls">
            <p>
              Hội thoại <strong>{data.total}</strong>
            </p>
            <p>
              Đơn từ trợ lý <strong>{data.orders}</strong>
            </p>
            <p>
              Lượt chưa có câu trả lời <strong>{data.unresolved}</strong>
            </p>
          </div>
          {data.ai_usage && <AssistantUsage usage={data.ai_usage} />}
          <section className="admin-panel assistant-checkout">
            <h2>Cài đặt trợ lý</h2>
            {config ? (
              <form
                className="assistant-checkout"
                onSubmit={(event) => {
                  event.preventDefault()
                  void submit(async () => {
                    const saved: Settings = await mockApi.adminAssistant(
                      '',
                      'PATCH',
                      {
                        ...config,
                        suggestions: questions
                          .split('\n')
                          .map((item) => item.trim())
                          .filter(Boolean),
                      },
                    )
                    setData({ ...data, ...saved })
                    setConfig(undefined)
                    setNotice('Đã lưu cài đặt.')
                  })
                }}
              >
                <label>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={config.enabled}
                    onChange={(event) =>
                      setConfig({ ...config, enabled: event.target.checked })
                    }
                  />{' '}
                  Bật trợ lý
                </label>
                <label>
                  Lời chào
                  <textarea
                    required
                    maxLength={600}
                    value={config.greeting}
                    onChange={(event) =>
                      setConfig({ ...config, greeting: event.target.value })
                    }
                  />
                </label>
                <label>
                  Câu hỏi gợi ý (mỗi dòng một câu)
                  <textarea
                    rows={5}
                    value={questions}
                    onChange={(event) => setQuestions(event.target.value)}
                  />
                </label>
                <label>
                  Chính sách cửa hàng
                  <textarea
                    rows={5}
                    maxLength={8000}
                    value={config.policies}
                    onChange={(event) =>
                      setConfig({ ...config, policies: event.target.value })
                    }
                  />
                </label>
                <div className="assistant-controls">
                  <Button type="submit" disabled={busy}>
                    Lưu
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setConfig(undefined)}
                  >
                    Đóng
                  </Button>
                </div>
              </form>
            ) : (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setConfig({
                    enabled: data.enabled,
                    greeting: data.greeting,
                    suggestions: data.suggestions,
                    policies: data.policies,
                  })
                  setQuestions(data.suggestions.join('\n'))
                }}
              >
                Sửa cài đặt
              </Button>
            )}
          </section>
          <section className="admin-panel assistant-checkout">
            <h2>Hội thoại</h2>
            {data.conversations.length ? (
              <label>
                Khách hàng
                <select
                  value={selected}
                  disabled={busy}
                  onChange={(event) => {
                    setReply('')
                    setMessages([])
                    setSelected(event.target.value)
                  }}
                >
                  <option value="">Chọn hội thoại</option>
                  {data.conversations.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.support_requested ? 'Cần hỗ trợ · ' : ''}
                      {item.owner__email ?? 'Khách vãng lai'} ·{' '}
                      {formatChatTime(item.updated_at)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p>Chưa có hội thoại.</p>
            )}
            {selected && (
              <>
                <div className="assistant-messages" style={{ maxHeight: 380 }}>
                  {messages.map((entry) => (
                    <p
                      key={entry.id}
                      className={`assistant-message assistant-${entry.role}`}
                    >
                      <strong>
                        {entry.role === 'customer'
                          ? 'Khách'
                          : entry.role === 'staff'
                            ? 'Nhân viên'
                            : entry.role === 'order'
                              ? 'Đơn'
                              : 'Trợ lý'}{' '}
                        ·{' '}
                      </strong>
                      {entry.text}
                    </p>
                  ))}
                </div>
                <form
                  className="assistant-checkout"
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (!reply.trim()) return
                    void submit(async () => {
                      const next = await mockApi.adminAssistant(
                        `/${selected}`,
                        'POST',
                        { text: reply.trim() },
                      )
                      setMessages(next.messages)
                      setReply('')
                    })
                  }}
                >
                  <label>
                    Phản hồi của nhân viên
                    <textarea
                      maxLength={2000}
                      required
                      value={reply}
                      onChange={(event) => setReply(event.target.value)}
                    />
                  </label>
                  <Button type="submit" disabled={busy || !reply.trim()}>
                    Gửi phản hồi
                  </Button>
                </form>
              </>
            )}
          </section>
        </>
      )}
    </div>
  )
}

function AssistantUsage({ usage }: { usage: Usage }) {
  const turns = usage.turns
  const rows = Object.entries(usage.providers ?? {}).filter(
    ([, value]) => value.requests > 0,
  )
  const percent = (part: number, total: number) =>
    total
      ? new Intl.NumberFormat('vi-VN', {
          style: 'percent',
          maximumFractionDigits: 1,
        }).format(part / total)
      : '—'
  return (
    <section
      className="admin-panel assistant-checkout"
      aria-label="Sử dụng AI trong ngày UTC"
    >
      <h2>Sử dụng AI hôm nay (UTC)</h2>
      {usage.unavailable || !turns ? (
        <p>Chưa đọc được số liệu sử dụng AI.</p>
      ) : (
        <>
          {!usage.shared && <p>Số liệu của tiến trình hiện tại.</p>}
          <dl className="assistant-controls">
            <div>
              <dt>Tin nhắn</dt>
              <dd>{turns.messages}</dd>
            </div>
            <div>
              <dt>Xử lý cục bộ</dt>
              <dd>{turns.local}</dd>
            </div>
            <div>
              <dt>Trả lời có AI</dt>
              <dd>{turns.ai}</dd>
            </div>
            <div>
              <dt>Dùng phương án dự phòng</dt>
              <dd>{percent(turns.fallback, turns.messages)}</dd>
            </div>
            <div>
              <dt>Từ bộ nhớ đệm</dt>
              <dd>{turns.cache_hits}</dd>
            </div>
            <div>
              <dt>Bị giới hạn AI</dt>
              <dd>{turns.limited}</dd>
            </div>
            <div>
              <dt>Phản hồi trung bình</dt>
              <dd>
                {turns.messages
                  ? Math.round(turns.ms / turns.messages) + ' ms'
                  : '—'}
              </dd>
            </div>
            <div>
              <dt>Đặt COD thành công qua chat</dt>
              <dd>
                {turns.orders}/{turns.confirmations}
              </dd>
            </div>
          </dl>
          {rows.length ? (
            <div style={{ overflowX: 'auto' }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Nhà cung cấp</th>
                    <th scope="col">Lượt gọi</th>
                    <th scope="col">Lỗi</th>
                    <th scope="col">Quota</th>
                    <th scope="col">Quá thời hạn</th>
                    <th scope="col">Token vào / ra</th>
                    <th scope="col">Trung bình</th>
                    <th scope="col">USD ước tính</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([name, row]) => (
                    <tr key={name}>
                      <th scope="row">{name}</th>
                      <td>{row.requests}</td>
                      <td>{row.errors}</td>
                      <td>{row.quota}</td>
                      <td>{row.timeout}</td>
                      <td>
                        {row.input.toLocaleString('vi-VN')} /{' '}
                        {row.output.toLocaleString('vi-VN')}
                      </td>
                      <td>{Math.round(row.ms / row.requests)} ms</td>
                      <td>{row.estimated_usd ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Chưa có lượt gọi AI trong ngày.</p>
          )}
        </>
      )}
    </section>
  )
}
