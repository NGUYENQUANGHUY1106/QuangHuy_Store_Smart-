import { Ionicons } from '@react-native-vector-icons/ionicons'
import { router } from 'expo-router'
import type { ComponentProps } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Action, Screen, styles } from '../../components/Ui'
import { colors } from '../../constants/theme'
import { useStoreSession } from '../../hooks/useStoreSession'
import { storeRoute } from '../../utils/storeRoute'

type Row = {
  label: string
  path: string
  icon: ComponentProps<typeof Ionicons>['name']
}
const account: Row[] = [
  {
    label: 'Đơn hàng của tôi',
    path: '/account/orders',
    icon: 'receipt-outline',
  },
  { label: 'Thông tin cá nhân', path: '/account', icon: 'person-outline' },
  { label: 'Sổ địa chỉ', path: '/account/addresses', icon: 'location-outline' },
  {
    label: 'Đổi mật khẩu',
    path: '/account/security',
    icon: 'lock-closed-outline',
  },
]
const help: Row[] = [
  { label: 'Thương hiệu', path: '/brands', icon: 'pricetags-outline' },
  { label: 'Hướng dẫn chọn size', path: '/size-guide', icon: 'resize-outline' },
  { label: 'Bài viết', path: '/articles', icon: 'newspaper-outline' },
  { label: 'Câu hỏi thường gặp', path: '/faq', icon: 'help-circle-outline' },
  { label: 'Liên hệ & hỗ trợ', path: '/support', icon: 'chatbubble-outline' },
]

function Rows({
  items,
  isAccount = false,
}: {
  items: Row[]
  isAccount?: boolean
}) {
  return (
    <View style={local.list}>
      {items.map(({ label, path, icon }, index) => (
        <Pressable
          key={path}
          accessibilityRole="link"
          onPress={() =>
            router.navigate(storeRoute(path, isAccount ? '/more' : '/store'))
          }
          style={({ pressed }) => [
            local.row,
            index > 0 && local.separator,
            pressed && local.pressed,
          ]}
        >
          <Ionicons name={icon} size={19} color={colors.muted} />
          <Text style={local.label}>{label}</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.muted} />
        </Pressable>
      ))}
    </View>
  )
}

export default function MoreScreen() {
  const user = useStoreSession()
  return (
    <Screen>
      <View style={styles.box}>
        <View style={local.profile}>
          <View style={local.avatar}>
            <Ionicons name="person-outline" size={22} color={colors.accent} />
          </View>
          <View style={local.identity}>
            <Text style={local.name}>
              {user?.name || 'Tài khoản Quang Huy Sport'}
            </Text>
            {!user && (
              <Text style={styles.muted}>
                Đăng nhập để xem đơn hàng và địa chỉ.
              </Text>
            )}
          </View>
        </View>
        {!user && (
          <View style={styles.actions}>
            <Action
              label="Đăng nhập"
              onPress={() => router.navigate(storeRoute('/login', '/more'))}
            />
            <Action
              label="Đăng ký"
              secondary
              onPress={() => router.navigate(storeRoute('/register', '/more'))}
            />
          </View>
        )}
      </View>
      {user && (
        <>
          <Text style={styles.heading}>Tài khoản và đơn hàng</Text>
          <Rows items={account} isAccount />
        </>
      )}
      <Text style={styles.heading}>Hỗ trợ mua sắm</Text>
      <Rows items={help} />
      {(!user || user.admin) && (
        <Rows
          items={[
            {
              label: 'Khu vực quản trị',
              path: '/admin',
              icon: 'settings-outline',
            },
          ]}
          isAccount
        />
      )}
    </Screen>
  )
}

const local = StyleSheet.create({
  profile: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#fff0e7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  identity: { flex: 1, gap: 4 },
  name: { color: colors.ink, fontSize: 17, fontWeight: '600' },
  list: {
    backgroundColor: colors.paper,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 48,
  },
  separator: {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pressed: { backgroundColor: colors.canvas },
  label: { flex: 1, color: colors.ink, fontSize: 15 },
})
