import { Ionicons } from '@react-native-vector-icons/ionicons'
import { randomUUID } from 'expo-crypto'
import { router } from 'expo-router'
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '../constants/theme'
import {
  assistantApi,
  assistantLogin,
  assistantLogout,
  type AssistantCard,
  type AssistantThread,
  type AssistantUser,
  type AssistantVariant,
} from '../services/assistant'
import { storeRoute } from '../utils/storeRoute'
import { formatVnd } from '../utils/catalog'
import { Action, Choice, Photo, styles } from './Ui'

type Selection = {
  card: AssistantCard
  variant: AssistantVariant
  quantity: number
}
const customerPages: Record<string, { path: string; label: string }> = {
  cart: { path: '/cart', label: 'Mở giỏ hàng' },
  orders: { path: '/account/orders', label: 'Đơn hàng của tôi' },
  search: { path: '/search', label: 'Tìm sản phẩm' },
  size_guide: { path: '/size-guide', label: 'Hướng dẫn chọn size' },
  support: { path: '/support', label: 'Mở trang hỗ trợ' },
  login: { path: '/login', label: 'Đăng nhập' },
}

type CartLine = {
  id: string
  product_name: string
  color: string
  size: string
  qty: number
  stock_qty: number
}

type Quote = {
  subtotal: string
  discount: string
  shipping: string
  total: string
  quote_token: string
}
type Order = { id: string; number: string }
type Address = {
  id: string
  receiver: string
  phone: string
  street: string
  is_default: boolean
}

export function NativeShoppingAssistant({ visible }: { visible: boolean }) {
  const insets = useSafeAreaInsets()
  const [open, setOpen] = useState(false)
  const [thread, setThread] = useState<AssistantThread>()
  const [user, setUser] = useState<AssistantUser>()
  const [showLogin, setShowLogin] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [useAi, setUseAi] = useState(false)
  const [selection, setSelection] = useState<Selection>()
  const [cart, setCart] = useState<CartLine[]>()
  const [busy, setBusy] = useState(false)
  const [busyLabel, setBusyLabel] = useState('Trợ lý đang xử lý…')
  const [error, setError] = useState('')
  const pending = useRef(false)
  const id = useRef<string | null>(null)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)

  useEffect(() => {
    if (!open) return
    let live = true
    async function load() {
      const requested = id.current
      try {
        const next = await assistantApi<AssistantThread>(
          '/shopping-assistant',
          undefined,
          requested ? { 'X-Assistant-Conversation': requested } : undefined,
        )
        if (live && !pending.current && id.current === requested) {
          id.current = next.id
          setThread(next)
        }
      } catch (failure) {
        if (live && !pending.current)
          setError(
            failure instanceof Error
              ? failure.message
              : 'Chưa tải được trợ lý.',
          )
      }
    }
    void load()
    const timer = setInterval(() => {
      if (!pending.current) void load()
    }, 5000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [open, user?.id])

  const lastId = thread?.messages.at(-1)?.id
  useEffect(() => {
    if (open) scroll.current?.scrollToEnd({ animated: true })
  }, [open, lastId, selection, showLogin])

  async function act(action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Không xử lý được yêu cầu.',
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  function turn(body: {
    text?: string
    product?: string
    new?: boolean
    checkout_confirmation?: string
    variant_id?: string
    quantity?: number
  }) {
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
    void act(async () => {
      const next = await assistantApi<AssistantThread>('/shopping-assistant', {
        ...body,
        use_ai: useAi,
        conversation: id.current,
      })
      id.current = next.id
      setThread(next)
      if (next.cart_changed && cart) await refreshCart()
      if (body.text === message.trim()) setMessage('')
      if (body.new) setSelection(undefined)
    })
  }

  async function refreshCart() {
    const result = await assistantApi<{ items: CartLine[] }>('/cart')
    setCart(result.items)
  }

  function begin(next: Selection) {
    setSelection(next)
    if (!user) setShowLogin(true)
  }

  return (
    <>
      {visible && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mở trợ lý mua sắm"
          onPress={() => setOpen(true)}
          style={[local.launch, { bottom: insets.bottom + 70 }]}
        >
          <Ionicons
            name="chatbubble-ellipses-outline"
            size={24}
            color={colors.ink}
          />
        </Pressable>
      )}
      <Modal
        visible={open && visible}
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        <SafeAreaView style={local.canvas}>
          <KeyboardAvoidingView
            style={local.canvas}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={local.row}>
              <Text style={[styles.heading, local.fill]}>
                Trợ lý Quang Huy Sport
              </Text>
              <Action label="Đóng" secondary onPress={() => setOpen(false)} />
            </View>
            <ScrollView
              ref={scroll}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={local.content}
            >
              <Text style={styles.copy}>
                {thread?.greeting ?? 'Trợ lý mua sắm · Đang kết nối…'}
              </Text>
              {!thread?.messages.length &&
                thread?.suggestions.map((item) => (
                  <Action
                    key={item}
                    label={item}
                    secondary
                    disabled={busy || !thread.enabled}
                    onPress={() => turn({ text: item })}
                  />
                ))}
              {thread?.messages.map((item) => {
                if (item.role === 'action') {
                  const selected = thread.selection
                  if (
                    item.text === 'online_checkout' &&
                    selected?.slug &&
                    selected.variant_id
                  ) {
                    const params = new URLSearchParams({
                      product: selected.slug,
                      variant: selected.variant_id,
                      qty: String(selected.quantity ?? 1),
                    })
                    return (
                      <Action
                        key={item.id}
                        label="Đến trang thanh toán"
                        onPress={() => {
                          setOpen(false)
                          router.navigate(storeRoute(`/checkout?${params}`))
                        }}
                      />
                    )
                  }
                  const page = customerPages[item.text]
                  return (
                    page && (
                      <Action
                        key={item.id}
                        label={page.label}
                        secondary
                        onPress={() => {
                          if (page.path === '/cart' && user) {
                            void act(refreshCart)
                          } else {
                            setOpen(false)
                            router.navigate(storeRoute(page.path))
                          }
                        }}
                      />
                    )
                  )
                }
                return (
                  <View key={item.id} style={styles.box}>
                    <Text style={styles.copy}>
                      {item.role === 'order'
                        ? `Đặt hàng thành công! Mã đơn ${item.text}`
                        : item.role === 'assistant'
                          ? item.text
                              .split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/)
                              .map((part, index) =>
                                part.startsWith('**') &&
                                part.endsWith('**') &&
                                part.length > 4 ? (
                                  <Text key={index} style={styles.heading}>
                                    {part.slice(2, -2)}
                                  </Text>
                                ) : part.startsWith('`') &&
                                  part.endsWith('`') &&
                                  part.length > 2 ? (
                                  part.slice(1, -1)
                                ) : (
                                  part
                                ),
                              )
                          : `${item.role === 'staff' ? 'Nhân viên: ' : item.role === 'customer' ? 'Bạn: ' : ''}${item.text}`}
                    </Text>
                    {item.role === 'order' && (
                      <Action
                        label="Theo dõi đơn hàng"
                        secondary
                        onPress={() => {
                          setOpen(false)
                          router.navigate(
                            storeRoute(
                              `/account/orders/${encodeURIComponent(item.text)}`,
                            ),
                          )
                        }}
                      />
                    )}
                    {!!item.cards.length && (
                      <ScrollView
                        horizontal
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={local.cards}
                      >
                        {item.cards.map((card) => (
                          <NativeAssistantCard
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
                              turn({ product: card.slug, variant_id, quantity })
                            }
                            onSelect={
                              item.cards.length > 1
                                ? () => turn({ product: card.slug })
                                : undefined
                            }
                            onBuy={begin}
                            onAdd={(next) => {
                              if (!user) {
                                setShowLogin(true)
                                return
                              }
                              void act(async () => {
                                await assistantApi('/cart/items', {
                                  variant_id: next.variant.id,
                                  qty: next.quantity,
                                })
                                if (cart) await refreshCart()
                                setError('Đã thêm vào giỏ hàng.')
                              })
                            }}
                            onDetails={() => {
                              setOpen(false)
                              router.navigate({
                                pathname: '/products/[slug]',
                                params: { slug: card.slug },
                              })
                            }}
                          />
                        ))}
                      </ScrollView>
                    )}
                  </View>
                )
              })}
              {thread?.shipping_choices?.map(
                ({ number, recipient, street }) => (
                  <Action
                    key={number}
                    label={`${number}. ${recipient} · ${street}`}
                    disabled={busy}
                    onPress={() => turn({ text: String(number) })}
                  />
                ),
              )}
              {thread?.checkout_preview && !selection && (
                <View style={styles.box}>
                  <Text style={styles.heading}>Xem trước đơn COD</Text>
                  {thread.checkout_preview.street && (
                    <Text style={styles.copy}>
                      Giao cho {thread.checkout_preview.recipient} ·{' '}
                      {thread.checkout_preview.street} · •••
                      {thread.checkout_preview.phone_suffix}
                    </Text>
                  )}
                  <Text style={styles.copy}>
                    {thread.checkout_preview.product} ·{' '}
                    {thread.checkout_preview.color} /{' '}
                    {thread.checkout_preview.size} ×{' '}
                    {thread.checkout_preview.quantity}
                  </Text>
                  <Text style={styles.copy}>
                    Tiền hàng {formatVnd(thread.checkout_preview.subtotal)} ·
                    Giảm {formatVnd(thread.checkout_preview.discount)}
                  </Text>
                  <Text style={styles.copy}>
                    Vận chuyển {formatVnd(thread.checkout_preview.shipping)} ·
                    Tổng {formatVnd(thread.checkout_preview.total)}
                  </Text>
                  <Action
                    disabled={busy}
                    label="Xác nhận đặt hàng"
                    onPress={() =>
                      turn({
                        text: 'Xác nhận đặt hàng',
                        checkout_confirmation:
                          thread.checkout_preview?.confirmation,
                      })
                    }
                  />
                  <Action
                    secondary
                    disabled={busy}
                    label="Đổi địa chỉ"
                    onPress={() => turn({ text: 'Đổi địa chỉ' })}
                  />
                  <Action
                    secondary
                    disabled={busy}
                    label="Hủy bản nháp"
                    onPress={() => turn({ text: 'Hủy đặt hàng' })}
                  />
                </View>
              )}
              {cart && user && (
                <View style={styles.box}>
                  <Text style={styles.heading}>Giỏ hàng</Text>
                  {cart.length === 0 && (
                    <Text style={styles.copy}>Giỏ hàng đang trống.</Text>
                  )}
                  {cart.map((item) => {
                    const change = (qty?: number) =>
                      void act(async () => {
                        await assistantApi(
                          `/cart/items/${encodeURIComponent(item.id)}`,
                          qty === undefined ? undefined : { qty },
                          undefined,
                          qty === undefined ? 'DELETE' : 'PATCH',
                        )
                        await refreshCart()
                      })
                    return (
                      <View key={item.id}>
                        <Text style={styles.copy}>
                          {item.product_name} · {item.color} / {item.size} ×{' '}
                          {item.qty}
                        </Text>
                        <View style={local.row}>
                          <Action
                            secondary
                            label="Giảm"
                            disabled={busy || item.qty <= 1}
                            onPress={() => change(item.qty - 1)}
                          />
                          <Action
                            secondary
                            label="Tăng"
                            disabled={busy || item.qty >= item.stock_qty}
                            onPress={() => change(item.qty + 1)}
                          />
                          <Action
                            secondary
                            label="Xóa"
                            disabled={busy}
                            onPress={() => change()}
                          />
                        </View>
                      </View>
                    )
                  })}
                  <Action
                    secondary
                    label="Đóng giỏ hàng"
                    onPress={() => setCart(undefined)}
                  />
                </View>
              )}
              {showLogin && !user && (
                <View style={styles.box}>
                  <Text style={styles.heading}>
                    Đăng nhập để đặt hàng và đồng bộ hội thoại
                  </Text>
                  <NativeField
                    label="Email"
                    value={email}
                    edit={setEmail}
                    keyboard="email-address"
                  />
                  <NativeField
                    label="Mật khẩu"
                    value={password}
                    edit={setPassword}
                    password
                  />
                  <Action
                    label="Đăng nhập"
                    disabled={busy || !email.trim() || !password}
                    onPress={() =>
                      void act(async () => {
                        const customer = await assistantLogin(
                          email.trim(),
                          password,
                        )
                        id.current = null
                        setThread(undefined)
                        setUser(customer)
                        setShowLogin(false)
                        setPassword('')
                      })
                    }
                  />
                </View>
              )}
              {selection && user && (
                <NativeAssistantCheckout
                  key={selection.variant.id}
                  selection={selection}
                  user={user}
                  conversation={id.current}
                  onClose={() => setSelection(undefined)}
                  onOrder={(order) => {
                    setOpen(false)
                    router.navigate(
                      storeRoute(
                        `/account/orders/${encodeURIComponent(order.id)}`,
                      ),
                    )
                  }}
                />
              )}
              {busy && (
                <ActivityIndicator
                  color={colors.accent}
                  accessibilityLabel={busyLabel}
                />
              )}
            </ScrollView>
            {Boolean(error) && (
              <Text
                style={[styles.copy, local.notice]}
                accessibilityLiveRegion="polite"
              >
                {error}
              </Text>
            )}
            {thread?.ai_available !== false && (
              <View style={local.row}>
                <Text style={[styles.copy, local.fill]}>Dùng AI để tư vấn</Text>
                <Switch
                  value={useAi}
                  accessibilityLabel="Dùng AI để tư vấn"
                  onValueChange={setUseAi}
                />
              </View>
            )}
            <View style={local.toolbar}>
              <Action
                secondary
                label="Giỏ hàng"
                disabled={busy}
                onPress={() => {
                  if (user) void act(refreshCart)
                  else setShowLogin(true)
                }}
              />
              <Action
                label="Hội thoại mới"
                secondary
                disabled={busy}
                onPress={() => turn({ new: true })}
              />
              <Action
                label="Gặp nhân viên"
                secondary
                disabled={busy}
                onPress={() =>
                  user ? turn({ text: 'Gặp nhân viên' }) : setShowLogin(true)
                }
              />
              <Action
                label={user ? 'Đăng xuất' : 'Đăng nhập'}
                secondary
                disabled={busy}
                onPress={() =>
                  user
                    ? void act(async () => {
                        try {
                          await assistantLogout()
                        } finally {
                          id.current = null
                          setThread(undefined)
                          setUser(undefined)
                          setCart(undefined)
                          setSelection(undefined)
                        }
                      })
                    : setShowLogin(true)
                }
              />
            </View>
            <View style={local.row}>
              <TextInput
                style={[local.field, local.fill]}
                accessibilityLabel="Tin nhắn cho trợ lý"
                placeholder="Hỏi về giày hoặc nhắn để đặt hàng…"
                value={message}
                onChangeText={setMessage}
                maxLength={480}
                returnKeyType="send"
                onSubmitEditing={() => {
                  if (message.trim()) turn({ text: message.trim() })
                }}
              />
              <Action
                label="Gửi"
                disabled={busy || !message.trim() || thread?.enabled === false}
                onPress={() => turn({ text: message.trim() })}
              />
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  )
}

function NativeAssistantCard({
  card,
  onSelect,
  onAdd,
  onBuy,
  onDetails,
  selected,
  onVariant,
}: {
  card: AssistantCard
  onSelect?: () => void
  onAdd: (value: Selection) => void
  onBuy: (value: Selection) => void
  onDetails: () => void
  selected?: AssistantThread['selection']
  onVariant: (id: string, quantity?: number) => void
}) {
  const [id, setId] = useState(
    card.variants.some((item) => item.id === selected?.variant_id)
      ? selected?.variant_id
      : card.variants.length === 1
        ? card.variants[0].id
        : undefined,
  )
  const [qty, setQty] = useState(
    String(selected?.quantity ?? card.requested_qty ?? 1),
  )
  const variant = card.variants.find((item) => item.id === id)
  const count = Number(qty)
  const selection =
    variant &&
    Number.isSafeInteger(count) &&
    count > 0 &&
    count <= variant.stock_qty
      ? { card, variant, quantity: count }
      : null
  return (
    <View style={[styles.box, local.card]}>
      <View style={local.photo}>
        <Photo source={variant?.thumbnail ?? card.thumbnail} />
      </View>
      <Text style={styles.muted}>{card.brand}</Text>
      <Text style={styles.heading}>{card.name}</Text>
      {onSelect ? (
        <Action label="Chọn mẫu này" onPress={onSelect} />
      ) : card.variants.length ? (
        <>
          {variant && (
            <Text style={styles.copy}>
              {formatVnd(variant.unit_price)} · Còn {variant.stock_qty}
            </Text>
          )}
          <View style={styles.wrap}>
            {card.variants.map((item) => (
              <Choice
                key={item.id}
                label={`${item.color} / ${item.size}`}
                onPress={() => {
                  setId(item.id)
                  onVariant(
                    item.id,
                    Number.isInteger(count) && count > 0 ? count : undefined,
                  )
                }}
                selected={id === item.id}
              />
            ))}
          </View>
          <NativeField
            label="Số lượng"
            value={qty}
            edit={setQty}
            onBlur={() => {
              if (selection && selected?.quantity !== count)
                onVariant(selection.variant.id, count)
            }}
            keyboard="number-pad"
          />
          <Action
            label="Thêm giỏ"
            disabled={!selection}
            secondary
            onPress={() => {
              if (selection) onAdd(selection)
            }}
          />
          <Action
            label="Mua ngay"
            disabled={!selection}
            onPress={() => {
              if (selection) onBuy(selection)
            }}
          />
        </>
      ) : (
        <Text style={styles.muted}>Không có biến thể phù hợp còn hàng.</Text>
      )}
      <Action label="Xem chi tiết" secondary onPress={onDetails} />
    </View>
  )
}

function NativeField({
  label,
  value,
  edit,
  keyboard,
  password,
  onBlur,
}: {
  label: string
  value: string
  edit: (value: string) => void
  keyboard?: 'email-address' | 'number-pad' | 'phone-pad'
  password?: boolean
  onBlur?: () => void
}) {
  return (
    <View>
      <Text style={styles.copy}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={local.field}
        value={value}
        onChangeText={edit}
        keyboardType={keyboard}
        secureTextEntry={password}
        onBlur={onBlur}
        autoCapitalize={
          keyboard === 'email-address' || password ? 'none' : 'sentences'
        }
      />
    </View>
  )
}

function NativeAssistantCheckout({
  selection,
  user,
  conversation,
  onClose,
  onOrder,
}: {
  selection: Selection
  user: AssistantUser
  conversation: string | null
  onClose: () => void
  onOrder: (order: Order) => void
}) {
  const [receiver, setReceiver] = useState(user.display_name ?? '')
  const [phone, setPhone] = useState(user.phone ?? '')
  const [street, setStreet] = useState('')
  const [note, setNote] = useState('')
  const [voucher, setVoucher] = useState('')
  const [addresses, setAddresses] = useState<Address[]>([])
  const [quote, setQuote] = useState<Quote>()
  const [order, setOrder] = useState<Order>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const intent = useRef({ body: '', key: '' })
  const { card, variant, quantity } = selection
  useEffect(() => {
    let active = true
    assistantApi<{ results: Address[] }>('/addresses')
      .then(({ results }) => {
        if (active) setAddresses(results)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])
  const ready = Boolean(receiver.trim() && phone.trim() && street.trim())
  async function submit() {
    if (pending.current || !ready || order) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const direct_item = { variant_id: variant.id, qty: quantity }
      const draft = { direct_item, voucher_code: voucher.trim() }
      if (!quote) {
        setQuote(await assistantApi<Quote>('/checkout/quote', draft))
        return
      }
      const payload = {
        ...draft,
        ...(conversation ? { assistant_conversation: conversation } : {}),
        payment_method: 'COD',
        quote_token: quote.quote_token,
        address_snapshot: { receiver, phone, street, note, email: user.email },
      }
      const body = JSON.stringify(payload)
      if (intent.current.body !== body)
        intent.current = { body, key: randomUUID() }
      setOrder(
        await assistantApi<Order>('/checkout/orders', payload, {
          'Idempotency-Key': intent.current.key,
        }),
      )
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Không tạo được đơn.',
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  if (order)
    return (
      <View style={styles.box}>
        <Text style={styles.heading}>Đặt hàng thành công!</Text>
        <Text style={styles.copy}>{order.number}</Text>
        <Action label="Xem đơn hàng" onPress={() => onOrder(order)} />
        <Action label="Xong" onPress={onClose} secondary />
      </View>
    )
  return (
    <View style={styles.box}>
      <Text style={styles.heading}>Đặt hàng COD</Text>
      <Text style={styles.copy}>
        {card.name} · {variant.color} / {variant.size} × {quantity}
      </Text>
      {quote ? (
        <>
          <Text style={styles.copy}>
            {receiver} · {phone}
            {'\n'}
            {street}
            {'\n'}
            {note}
          </Text>
          <Text style={styles.copy}>
            Tiền hàng {formatVnd(quote.subtotal)} · Giảm{' '}
            {formatVnd(quote.discount)} · Ship {formatVnd(quote.shipping)}
          </Text>
          <Text style={styles.heading}>Tổng {formatVnd(quote.total)}</Text>
        </>
      ) : (
        <>
          {addresses.map((address) => (
            <Action
              key={address.id}
              label={`${address.is_default ? 'Địa chỉ mặc định · ' : ''}${address.street}`}
              secondary
              onPress={() => {
                setReceiver(address.receiver)
                setPhone(address.phone)
                setStreet(address.street)
              }}
            />
          ))}
          <NativeField label="Người nhận" value={receiver} edit={setReceiver} />
          <NativeField
            label="Điện thoại"
            value={phone}
            edit={setPhone}
            keyboard="phone-pad"
          />
          <NativeField label="Địa chỉ" value={street} edit={setStreet} />
          <NativeField label="Ghi chú" value={note} edit={setNote} />
          <NativeField label="Mã giảm giá" value={voucher} edit={setVoucher} />
        </>
      )}
      {Boolean(error) && (
        <Text style={styles.copy} accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
      <Action
        label={
          busy ? 'Đang xử lý…' : quote ? 'Xác nhận đặt hàng' : 'Lấy báo giá'
        }
        onPress={() => void submit()}
        disabled={busy || !ready}
      />
      <Action
        label={quote ? 'Sửa thông tin / báo giá lại' : 'Đóng đặt hàng'}
        disabled={busy}
        onPress={quote ? () => setQuote(undefined) : onClose}
        secondary
      />
    </View>
  )
}

const local = StyleSheet.create({
  canvas: { flex: 1, backgroundColor: colors.canvas },
  launch: {
    position: 'absolute',
    right: 14,
    zIndex: 40,
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.orange,
  },
  row: { flexDirection: 'row', alignItems: 'center', padding: 8, gap: 6 },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 8,
    gap: 5,
  },
  fill: { flex: 1 },
  content: { padding: 10, gap: 8 },
  cards: { gap: 8 },
  card: { width: 242 },
  photo: { height: 98 },
  notice: { paddingHorizontal: 10 },
  field: {
    minHeight: 42,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
    color: colors.ink,
    paddingHorizontal: 9,
    borderRadius: 6,
  },
})
