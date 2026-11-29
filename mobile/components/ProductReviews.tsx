import { useCallback, useState } from 'react'
import { Text, View } from 'react-native'
import { useRequest } from '../hooks/useRequest'
import { reviews } from '../services/catalog'
import { webProductPath } from '../utils/storeRoute'
import { Action, Photo, State, styles } from './Ui'

function dateLabel(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('vi-VN')
}

export function ProductReviews({ slug }: { slug: string }) {
  const [page, setPage] = useState(1)
  const load = useCallback(
    (signal: AbortSignal) => reviews(slug, page, signal),
    [slug, page],
  )
  const result = useRequest(load)
  return (
    <View style={styles.box}>
      <Text style={styles.heading}>
        Đánh giá sản phẩm{result.data ? ` (${result.data.count})` : ''}
      </Text>
      <State
        loading={result.loading}
        error={result.error}
        retry={result.reload}
        empty={
          result.data?.count === 0 ? 'Sản phẩm chưa có đánh giá.' : undefined
        }
      />
      {result.data?.results.map((item) => (
        <View key={item.id} style={styles.box}>
          <View style={styles.wrap}>
            {item.avatar_url && (
              <View style={{ width: 38 }}>
                <Photo source={item.avatar_url} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.productName}>{item.author}</Text>
              <Text style={styles.muted}>
                {dateLabel(item.created_at)} · Đã mua hàng
              </Text>
            </View>
            <Text style={styles.price}>{item.rating}/5 sao</Text>
          </View>
          {item.thumbnail && (
            <View style={{ width: 75 }}>
              <Photo source={item.thumbnail} label={item.product_name} />
            </View>
          )}
          <Text style={styles.muted}>
            {item.product_name} · {item.color} · Size {item.size}
          </Text>
          <Text style={styles.copy}>{item.body}</Text>
          {item.replies.map((reply) => (
            <View key={reply.id} style={styles.box}>
              <View style={styles.wrap}>
                {reply.avatar_url && (
                  <View style={{ width: 32 }}>
                    <Photo source={reply.avatar_url} />
                  </View>
                )}
                <Text style={styles.productName}>{reply.author}</Text>
                <Text style={styles.muted}>{dateLabel(reply.created_at)}</Text>
              </View>
              <Text style={styles.copy}>{reply.body}</Text>
            </View>
          ))}
        </View>
      ))}
      {result.data && (page > 1 || result.data.next) && (
        <View style={styles.actions}>
          <Action
            label="Trang trước"
            secondary
            disabled={page === 1}
            onPress={() => setPage((value) => value - 1)}
          />
          <Action
            label="Trang sau"
            secondary
            disabled={!result.data.next}
            onPress={() => setPage((value) => value + 1)}
          />
        </View>
      )}
      <Action
        label="Viết hoặc phản hồi đánh giá"
        storePath={webProductPath(slug) + '#reviews'}
        secondary
      />
    </View>
  )
}
