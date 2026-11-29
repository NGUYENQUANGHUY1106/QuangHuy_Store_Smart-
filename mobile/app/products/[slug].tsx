import { useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  Action,
  Choice,
  Photo,
  Screen,
  State,
  styles,
} from '../../components/Ui'
import { ProductReviews } from '../../components/ProductReviews'
import { colors } from '../../constants/theme'
import { useRequest } from '../../hooks/useRequest'
import { detail } from '../../services/catalog'
import type { ProductDetail } from '../../types/catalog'
import { formatVnd, galleryForColor } from '../../utils/catalog'
import { checkoutPath, webProductPath } from '../../utils/storeRoute'

export default function ProductScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const load = useCallback(
    (signal: AbortSignal) => detail(slug, signal),
    [slug],
  )
  const result = useRequest(load, Boolean(slug))
  return (
    <Screen refresh={result.reload} refreshing={result.loading}>
      <State
        loading={result.loading}
        error={result.error}
        retry={result.reload}
      />
      {result.data && (
        <ProductContent key={result.data.id} product={result.data} />
      )}
    </Screen>
  )
}

function ProductContent({ product }: { product: ProductDetail }) {
  const colorsAvailable = [
    ...new Set(product.variants.map((variant) => variant.color)),
  ]
  const firstColor = product.variants.find(
    (variant) =>
      variant.id ===
      product.images.find((image) => image.variant_id)?.variant_id,
  )?.color
  const [color, setColor] = useState(firstColor ?? colorsAvailable[0] ?? '')
  const [size, setSize] = useState('')
  const [qty, setQty] = useState(1)
  const [photoId, setPhotoId] = useState('')
  const [zoom, setZoom] = useState(false)
  const choices = product.variants.filter((variant) => variant.color === color)
  const sizes = [...new Set(product.variants.map((variant) => variant.size))]
  const selected = choices.find((variant) => variant.size === size)
  const gallery = galleryForColor(product, color)
  const photo = gallery.find((image) => image.id === photoId) ?? gallery[0]
  const source =
    photo?.url ?? (product.images.length ? undefined : product.thumbnail)
  const selectedPrice =
    selected?.unit_price ??
    (choices.length
      ? choices.reduce(
          (lowest, variant) =>
            Number(variant.unit_price) < Number(lowest)
              ? variant.unit_price
              : lowest,
          choices[0].unit_price,
        )
      : product.from_price)
  const link = webProductPath(product.slug)

  return (
    <>
      <Text style={styles.muted}>
        {product.brand.name} · {product.category.name}
      </Text>
      <Text style={styles.title}>{product.name}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Mở ảnh lớn"
        onPress={() => setZoom(true)}
        disabled={!source}
      >
        <Photo source={source} label={photo?.alt_text || product.name} />
      </Pressable>
      {gallery.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator
          contentContainerStyle={local.thumbs}
        >
          {gallery.map((item, index) => (
            <Pressable
              key={item.id}
              style={[local.thumb, item.id === photo?.id && local.activeThumb]}
              accessibilityRole="button"
              accessibilityLabel={item.alt_text || `Ảnh ${index + 1}`}
              accessibilityState={{ selected: item.id === photo?.id }}
              onPress={() => setPhotoId(item.id)}
            >
              <Photo source={item.url} />
            </Pressable>
          ))}
        </ScrollView>
      )}
      <Modal
        visible={zoom}
        animationType="fade"
        onRequestClose={() => setZoom(false)}
      >
        <SafeAreaView style={local.modal}>
          <Action label="Đóng ảnh" onPress={() => setZoom(false)} secondary />
          <View style={local.zoom}>
            <Photo source={source} label={photo?.alt_text || product.name} />
          </View>
        </SafeAreaView>
      </Modal>
      <Text style={styles.price}>{formatVnd(selectedPrice)}</Text>
      <View style={styles.box}>
        <Text style={styles.heading}>Màu sắc</Text>
        <View style={styles.wrap}>
          {colorsAvailable.map((item) => (
            <Choice
              key={item}
              label={item}
              selected={item === color}
              onPress={() => {
                setColor(item)
                setSize('')
                setQty(1)
                setPhotoId('')
              }}
            />
          ))}
        </View>
        <Text style={styles.heading}>Chọn size</Text>
        <View style={styles.wrap}>
          {sizes.map((item) => (
            <Choice
              key={item}
              label={item}
              selected={item === size}
              disabled={
                !choices.some(
                  (variant) => variant.size === item && variant.stock_qty > 0,
                )
              }
              onPress={() => {
                setSize(item)
                setQty(1)
              }}
            />
          ))}
        </View>
        {selected && (
          <>
            <Text style={styles.muted}>
              SKU {selected.sku} · Còn {selected.stock_qty} sản phẩm
            </Text>
            <View style={styles.wrap}>
              <Action
                label="Giảm"
                onPress={() => setQty(qty - 1)}
                disabled={qty <= 1}
                secondary
              />
              <Text style={styles.copy}>{qty}</Text>
              <Action
                label="Tăng"
                onPress={() => setQty(qty + 1)}
                disabled={qty >= selected.stock_qty}
                secondary
              />
            </View>
            <Action
              label="Mua ngay"
              storePath={checkoutPath(product.slug, selected.id, qty)}
            />
          </>
        )}
        <Action
          label="Thêm vào giỏ hàng tại cửa hàng"
          storePath={link}
          secondary
        />
        <Action
          label="Chat về sản phẩm tại cửa hàng"
          storePath={link}
          secondary
        />
      </View>
      <Text style={styles.heading}>Mô tả</Text>
      <Text style={styles.copy}>{product.description || 'Chưa có mô tả.'}</Text>
      <ProductReviews slug={product.slug} />
      <Action label="Hướng dẫn chọn size" storePath={'/size-guide'} secondary />
    </>
  )
}

const local = StyleSheet.create({
  thumbs: { gap: 8 },
  thumb: {
    width: 67,
    padding: 2,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
  },
  activeThumb: { borderColor: colors.accent, borderWidth: 2, padding: 1 },
  modal: { flex: 1, backgroundColor: colors.canvas, padding: 16 },
  zoom: {
    flex: 1,
    justifyContent: 'center',
    width: '100%',
    maxWidth: 800,
    alignSelf: 'center',
  },
})
