import { Link, router, type Href } from 'expo-router'
import { useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { colors } from '../constants/theme'
import { imageUrl } from '../services/origin'
import type { Product } from '../types/catalog'
import { formatVnd } from '../utils/catalog'
import { storeRoute } from '../utils/storeRoute'

export function Screen({
  children,
  refresh,
  refreshing = false,
}: {
  children: ReactNode
  refresh?: () => void
  refreshing?: boolean
}) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        refresh && (
          <RefreshControl
            onRefresh={refresh}
            refreshing={refreshing}
            colors={[colors.accent]}
            tintColor={colors.accent}
          />
        )
      }
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {children}
    </ScrollView>
  )
}

export function Action({
  label,
  href,
  storePath,
  onPress,
  secondary,
  disabled,
}: {
  label: string
  href?: Href
  storePath?: string
  onPress?: () => void
  secondary?: boolean
  disabled?: boolean
}) {
  const button = (
    <Pressable
      accessibilityRole={href || storePath ? 'link' : 'button'}
      style={StyleSheet.flatten([
        styles.button,
        secondary && styles.secondary,
        disabled && styles.disabled,
      ])}
      onPress={
        storePath ? () => router.navigate(storeRoute(storePath)) : onPress
      }
      disabled={disabled}
      accessibilityState={{ disabled }}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  )
  return href ? (
    <Link href={href} asChild>
      {button}
    </Link>
  ) : (
    button
  )
}

export function Choice({
  label,
  selected,
  onPress,
  disabled,
}: {
  label: string
  selected: boolean
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      style={[
        styles.choice,
        selected && styles.chosen,
        disabled && styles.disabled,
      ]}
      onPress={onPress}
      disabled={disabled}
    >
      <Text style={[styles.buttonText, selected && styles.chosenText]}>
        {label}
      </Text>
    </Pressable>
  )
}

export function Photo({
  source,
  label,
}: {
  source?: string | null
  label?: string
}) {
  const uri = imageUrl(source)
  const [failed, setFailed] = useState<string>()
  return uri && failed !== uri ? (
    <Image
      key={uri}
      source={{ uri }}
      style={styles.photo}
      resizeMode="contain"
      onError={() => setFailed(uri)}
      accessibilityLabel={label}
      accessible={Boolean(label)}
    />
  ) : (
    <View style={[styles.photo, styles.noPhoto]}>
      <Text style={styles.muted}>Chưa có ảnh</Text>
    </View>
  )
}

export function ProductRow({ product }: { product: Product }) {
  return (
    <Link
      href={{ pathname: '/products/[slug]', params: { slug: product.slug } }}
      asChild
    >
      <Pressable accessibilityRole="link" style={styles.productRow}>
        <View style={styles.thumbnail}>
          <Photo source={product.thumbnail} />
        </View>
        <View style={styles.productText}>
          <Text style={styles.muted}>
            {product.brand.name} · {product.category.name}
          </Text>
          <Text style={styles.productName}>{product.name}</Text>
          <Text style={styles.price}>{formatVnd(product.from_price)}</Text>
          {!product.in_stock && <Text style={styles.muted}>Hết hàng</Text>}
        </View>
      </Pressable>
    </Link>
  )
}

export function State({
  loading,
  error,
  empty,
  retry,
}: {
  loading?: boolean
  error?: string
  empty?: string
  retry?: () => void
}) {
  if (!loading && !error && !empty) return null
  return (
    <View accessibilityLiveRegion="polite" style={styles.state}>
      {loading ? (
        <ActivityIndicator
          color={colors.accent}
          accessibilityLabel="Đang tải"
        />
      ) : (
        <Text style={error ? styles.error : styles.muted}>
          {error || empty}
        </Text>
      )}
      {error && retry && <Action label="Thử lại" onPress={retry} secondary />}
    </View>
  )
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: {
    padding: 16,
    gap: 16,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  title: { fontSize: 27, fontWeight: '700', color: colors.ink },
  heading: { fontSize: 18, fontWeight: '700', color: colors.ink },
  copy: { fontSize: 15, lineHeight: 23, color: colors.ink },
  muted: { fontSize: 13, lineHeight: 19, color: colors.muted },
  price: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  error: { color: '#9e231d', fontSize: 14 },
  box: {
    backgroundColor: colors.paper,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    gap: 10,
  },
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: {
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 6,
    backgroundColor: colors.orange,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
    textAlign: 'center',
  },
  secondary: {
    backgroundColor: colors.paper,
    borderColor: colors.border,
    borderWidth: 1,
  },
  disabled: { opacity: 0.48 },
  choice: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 6,
    backgroundColor: colors.paper,
  },
  chosen: { borderColor: colors.accent, backgroundColor: '#fff2eb' },
  chosenText: { color: colors.accent },
  field: {
    minHeight: 48,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.paper,
    borderRadius: 6,
    paddingHorizontal: 12,
    color: colors.ink,
    fontSize: 15,
  },
  state: { gap: 12, paddingVertical: 10 },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 88,
    padding: 8,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.paper,
    borderRadius: 8,
    marginBottom: 8,
  },
  productText: { flex: 1, gap: 3 },
  productName: { fontSize: 15, fontWeight: '700', color: colors.ink },
  thumbnail: { width: 77 },
  photo: {
    width: '100%',
    aspectRatio: 1,
    backgroundColor: '#e9e7e2',
    borderRadius: 6,
  },
  noPhoto: { justifyContent: 'center', alignItems: 'center' },
})
