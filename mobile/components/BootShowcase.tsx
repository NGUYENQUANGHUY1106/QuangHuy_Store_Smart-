import { Ionicons } from '@react-native-vector-icons/ionicons'
import { router } from 'expo-router'
import { useState } from 'react'
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { WebView } from 'react-native-webview'
import { colors } from '../constants/theme'
import { resolveStoreUrl, webOrigin } from '../services/origin'
import type { Product } from '../types/catalog'
import { formatVnd } from '../utils/catalog'
import { Photo, State, styles } from './Ui'

const productLink = (item: Product) => ({
  pathname: '/products/[slug]' as const,
  params: { slug: item.slug },
})

export function BootShowcase({
  boots,
  accessories,
}: {
  boots: Product[]
  accessories: Product[]
}) {
  const [filter, setFilter] = useState<'boots' | 'accessories'>('boots')
  const [shelfPage, setShelfPage] = useState(0)
  const shelf = filter === 'boots' ? boots : accessories
  const pageCount = Math.ceil(shelf.length / 4)
  const page = Math.min(shelfPage, Math.max(0, pageCount - 1))

  if (!boots.length && !accessories.length) return null

  return (
    <>
      {boots.length > 0 && <BootOrbit />}
      <Text style={styles.title}>Tủ giày và phụ kiện</Text>
      <View style={styles.wrap}>
        {(['boots', 'accessories'] as const).map((type) => (
          <Pressable
            key={type}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === type }}
            style={[local.filter, filter === type && local.activeFilter]}
            onPress={() => {
              setFilter(type)
              setShelfPage(0)
            }}
          >
            <Text style={styles.copy}>
              {type === 'boots' ? 'Giày bóng đá' : 'Phụ kiện'}
            </Text>
          </Pressable>
        ))}
      </View>
      {shelf.length ? (
        <View style={local.shelf}>
          <View style={local.shelfGrid}>
            {shelf.slice(page * 4, page * 4 + 4).map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="link"
                accessibilityLabel={`Xem ${item.name}`}
                onPress={() => router.push(productLink(item))}
                style={local.shelfCard}
              >
                <Photo source={item.thumbnail} />
                <Text style={local.shelfName}>{item.name}</Text>
                <Text style={local.shelfPrice}>
                  {formatVnd(item.from_price)}
                </Text>
              </Pressable>
            ))}
          </View>
          {pageCount > 1 && (
            <View style={local.controls}>
              <Arrow
                name="Kệ trước"
                direction="back"
                disabled={page === 0}
                onPress={() => setShelfPage(page - 1)}
              />
              <Text style={local.shelfPrice}>
                {page + 1} / {pageCount}
              </Text>
              <Arrow
                name="Kệ sau"
                direction="forward"
                disabled={page + 1 >= pageCount}
                onPress={() => setShelfPage(page + 1)}
              />
            </View>
          )}
        </View>
      ) : (
        <Text style={styles.muted}>Chưa có sản phẩm ở kệ này.</Text>
      )}
    </>
  )
}

function BootOrbit() {
  const uri = resolveStoreUrl('/mobile/boot-showcase')
  const { width } = useWindowDimensions()
  const [failed, setFailed] = useState(false)
  if (!uri || failed)
    return (
      <State
        error={
          uri
            ? 'Chưa tải được vòng trưng bày giày.'
            : 'Kiểm tra EXPO_PUBLIC_WEB_BASE_URL trong mobile/.env.'
        }
        retry={uri ? () => setFailed(false) : undefined}
      />
    )

  return (
    <View style={{ height: Math.max(374, Math.min(490, width * 0.62 + 120)) }}>
      <WebView
        source={{ uri }}
        startInLoadingState
        renderLoading={() => <State loading />}
        scrollEnabled={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        allowFileAccess={false}
        mixedContentMode="never"
        setSupportMultipleWindows={false}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={({ url }) => {
          if (url === uri) return true
          try {
            const target = new URL(url)
            const product = /^\/products\/([a-z0-9_-]{1,240})$/i.exec(
              target.pathname,
            )
            if (target.origin === webOrigin && product) {
              router.push({
                pathname: '/products/[slug]',
                params: { slug: product[1] },
              })
            }
          } catch {
            return false
          }
          return false
        }}
        onError={() => setFailed(true)}
        onHttpError={({ nativeEvent }) => {
          if (nativeEvent.url === uri) setFailed(true)
        }}
        onContentProcessDidTerminate={() => setFailed(true)}
        onRenderProcessGone={() => setFailed(true)}
      />
    </View>
  )
}

function Arrow({
  name,
  direction,
  onPress,
  disabled,
}: {
  name: string
  direction: 'back' | 'forward'
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled }}
      style={[local.arrow, disabled && { opacity: 0.45 }]}
      onPress={onPress}
      disabled={disabled}
    >
      <Ionicons
        name={direction === 'back' ? 'arrow-back' : 'arrow-forward'}
        color={colors.ink}
        size={20}
      />
    </Pressable>
  )
}

const local = StyleSheet.create({
  controls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
    padding: 8,
  },
  arrow: {
    height: 44,
    width: 44,
    borderRadius: 6,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filter: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  activeFilter: { borderBottomColor: colors.orange },
  shelf: { backgroundColor: '#30261e', borderRadius: 8, padding: 8, gap: 8 },
  shelfGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 8,
  },
  shelfCard: {
    width: '49%',
    padding: 8,
    borderRadius: 4,
    gap: 4,
    backgroundColor: '#49372b',
    borderBottomWidth: 2,
    borderBottomColor: '#8b6447',
  },
  shelfName: { color: '#fff8f0', fontSize: 14, fontWeight: '600' },
  shelfPrice: { color: '#ffdac1', fontSize: 13 },
})
