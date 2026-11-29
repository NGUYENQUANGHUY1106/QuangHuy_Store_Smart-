import { useCallback } from 'react'
import { Text, View } from 'react-native'
import { Action, ProductRow, Screen, State, styles } from '../../components/Ui'
import { BootShowcase } from '../../components/BootShowcase'
import { useRequest } from '../../hooks/useRequest'
import { products, resources } from '../../services/catalog'

export default function HomeScreen() {
  const load = useCallback(async (signal: AbortSignal) => {
    const [categories, latest, boots, accessories] = await Promise.all([
      resources('categories', signal),
      products({ sort: 'newest' }, signal),
      products({ category: 'giay-bong-da', in_stock: 'true' }, signal),
      products(
        {
          category: ['phu-kien', 'phu-kien-bong-da', 'bong-dung-cu'],
          in_stock: 'true',
        },
        signal,
      ),
    ])
    return {
      categories,
      latest: latest.results.slice(0, 6),
      boots: boots.results.filter((item) => item.thumbnail),
      accessories: accessories.results.filter((item) => item.thumbnail),
    }
  }, [])
  const home = useRequest(load)
  return (
    <Screen refresh={home.reload} refreshing={home.loading}>
      <View style={styles.box}>
        <Text style={styles.title}>Bứt tốc. Chinh phục sân cỏ.</Text>
        <Text style={styles.copy}>
          Giày bóng đá và trang phục thể thao Quang Huy Sport.
        </Text>
        <View style={styles.actions}>
          <Action label="Tìm sản phẩm" href="/catalog" />
        </View>
      </View>
      <State loading={home.loading} error={home.error} retry={home.reload} />
      {home.data && (
        <>
          {home.data.boots.length > 0 && (
            <Text style={styles.heading}>Giày bóng đá nổi bật</Text>
          )}
          <BootShowcase
            boots={home.data.boots}
            accessories={home.data.accessories}
          />
          <Text style={styles.heading}>Danh mục</Text>
          <View style={styles.wrap}>
            {home.data.categories.map((item) => (
              <Action
                key={item.id}
                label={item.name}
                href={{ pathname: '/catalog', params: { category: item.slug } }}
                secondary
              />
            ))}
          </View>
          <Text style={styles.heading}>Sản phẩm mới</Text>
          {home.data.latest.length ? (
            home.data.latest.map((item) => (
              <ProductRow key={item.id} product={item} />
            ))
          ) : (
            <State empty="Chưa có sản phẩm." />
          )}
          <Action label="Xem các thương hiệu" storePath={'/brands'} secondary />
        </>
      )}
    </Screen>
  )
}
