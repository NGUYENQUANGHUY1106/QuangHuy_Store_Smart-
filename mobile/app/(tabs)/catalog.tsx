import { useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import { Text, TextInput, View } from 'react-native'
import {
  Action,
  Choice,
  ProductRow,
  Screen,
  State,
  styles,
} from '../../components/Ui'
import { colors } from '../../constants/theme'
import { useRequest } from '../../hooks/useRequest'
import { products, resources, suggestions } from '../../services/catalog'

const orderOptions = [
  { value: 'newest', name: 'Mới nhất' },
  { value: 'price', name: 'Giá tăng' },
  { value: '-price', name: 'Giá giảm' },
  { value: 'name', name: 'Tên A–Z' },
]

const loadOptions = async (signal: AbortSignal) => {
  const [categories, brands] = await Promise.all([
    resources('categories', signal),
    resources('brands', signal),
  ])
  return { categories, brands }
}

export default function CatalogScreen() {
  const { category, brand } = useLocalSearchParams<{
    category?: string
    brand?: string
  }>()
  return (
    <CatalogResults
      key={JSON.stringify([category, brand])}
      startingCategory={category}
      startingBrand={brand}
    />
  )
}

function CatalogResults({
  startingCategory = '',
  startingBrand = '',
}: {
  startingCategory?: string
  startingBrand?: string
}) {
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(
    Boolean(startingCategory || startingBrand),
  )
  const [category, setCategory] = useState(startingCategory)
  const [brand, setBrand] = useState(startingBrand)
  const [sort, setSort] = useState('newest')
  const [inStock, setInStock] = useState(false)
  const [size, setSize] = useState('')
  const [color, setColor] = useState('')
  const [min, setMin] = useState('')
  const [max, setMax] = useState('')
  const [criteria, setCriteria] = useState({
    size: '',
    color: '',
    min: '',
    max: '',
  })
  const [invalid, setInvalid] = useState('')
  const [page, setPage] = useState(1)
  const phrase = input.trim()
  const loadMatches = useCallback(
    (signal: AbortSignal) => suggestions(phrase, signal),
    [phrase],
  )
  const matches = useRequest(
    loadMatches,
    Boolean(phrase) && phrase !== query,
    200,
  )
  const options = useRequest(loadOptions, filtersOpen)
  const loadList = useCallback(
    (signal: AbortSignal) =>
      products(
        {
          q: query,
          category,
          brand,
          sort,
          in_stock: inStock ? 'true' : '',
          size: criteria.size,
          color: criteria.color,
          min_price: criteria.min,
          max_price: criteria.max,
          page: String(page),
        },
        signal,
      ),
    [query, category, brand, sort, inStock, criteria, page],
  )
  const result = useRequest(loadList)

  function submit() {
    setQuery(phrase)
    setPage(1)
    if (phrase === query && page === 1) result.reload()
  }

  function applyCriteria() {
    const low = min.trim()
    const high = max.trim()
    if (
      (low && !/^\d+$/.test(low)) ||
      (high && !/^\d+$/.test(high)) ||
      (low && high && Number(low) > Number(high))
    ) {
      setInvalid('Nhập khoảng giá VND hợp lệ.')
      return
    }
    setInvalid('')
    setPage(1)
    setCriteria({
      size: size.trim(),
      color: color.trim(),
      min: low,
      max: high,
    })
  }

  function clearFilters() {
    setCategory('')
    setBrand('')
    setSort('newest')
    setInStock(false)
    setSize('')
    setColor('')
    setMin('')
    setMax('')
    setInvalid('')
    setPage(1)
    setCriteria({ size: '', color: '', min: '', max: '' })
  }

  return (
    <Screen
      refresh={() => {
        result.reload()
        options.reload()
        matches.reload()
      }}
      refreshing={result.loading}
    >
      <Text style={styles.title}>Tìm sản phẩm</Text>
      <TextInput
        style={styles.field}
        value={input}
        onChangeText={(text) => {
          setInput(text)
          if (!text.trim()) {
            setQuery('')
            setPage(1)
          }
        }}
        accessibilityLabel="Tìm kiếm sản phẩm"
        placeholder="Giày, áo, phụ kiện…"
        placeholderTextColor={colors.muted}
        maxLength={100}
        onSubmitEditing={submit}
        returnKeyType="search"
      />
      <View style={styles.actions}>
        <Action label="Tìm" onPress={submit} />
        <Action
          label={filtersOpen ? 'Ẩn bộ lọc' : 'Lọc và sắp xếp'}
          onPress={() => setFiltersOpen((value) => !value)}
          secondary
        />
      </View>
      {phrase !== query && Boolean(phrase) && (
        <View>
          <Text style={styles.heading}>Gợi ý</Text>
          <State
            loading={matches.loading}
            error={matches.error}
            retry={matches.reload}
            empty={
              matches.data &&
              !matches.data.products.length &&
              !matches.data.categories.length
                ? 'Không có gợi ý phù hợp.'
                : undefined
            }
          />
          {matches.data?.products.map((item) => (
            <ProductRow key={item.id} product={item} />
          ))}
          <View style={styles.wrap}>
            {matches.data?.categories.map((item) => (
              <Action
                key={item.id}
                label={item.name}
                secondary
                onPress={() => {
                  setCategory(item.slug)
                  setInput('')
                  setQuery('')
                  setPage(1)
                  setFiltersOpen(true)
                }}
              />
            ))}
          </View>
        </View>
      )}
      {filtersOpen && (
        <View style={styles.box}>
          <State
            loading={options.loading}
            error={options.error}
            retry={options.reload}
          />
          <Text style={styles.heading}>Danh mục</Text>
          <View style={styles.wrap}>
            <Choice
              label="Tất cả"
              selected={!category}
              onPress={() => {
                setCategory('')
                setPage(1)
              }}
            />
            {options.data?.categories.map((item) => (
              <Choice
                key={item.id}
                label={item.name}
                selected={category === item.slug}
                onPress={() => {
                  setCategory(item.slug)
                  setPage(1)
                }}
              />
            ))}
          </View>
          <Text style={styles.heading}>Thương hiệu</Text>
          <View style={styles.wrap}>
            <Choice
              label="Tất cả"
              selected={!brand}
              onPress={() => {
                setBrand('')
                setPage(1)
              }}
            />
            {options.data?.brands.map((item) => (
              <Choice
                key={item.id}
                label={item.name}
                selected={brand === item.slug}
                onPress={() => {
                  setBrand(item.slug)
                  setPage(1)
                }}
              />
            ))}
          </View>
          <Text style={styles.heading}>Sắp xếp</Text>
          <View style={styles.wrap}>
            {orderOptions.map((item) => (
              <Choice
                key={item.value}
                label={item.name}
                selected={sort === item.value}
                onPress={() => {
                  setSort(item.value)
                  setPage(1)
                }}
              />
            ))}
            <Choice
              label="Còn hàng"
              selected={inStock}
              onPress={() => {
                setInStock(!inStock)
                setPage(1)
              }}
            />
          </View>
          <TextInput
            value={size}
            onChangeText={setSize}
            placeholder="Size"
            accessibilityLabel="Size"
            placeholderTextColor={colors.muted}
            style={styles.field}
          />
          <TextInput
            value={color}
            onChangeText={setColor}
            placeholder="Màu sắc"
            accessibilityLabel="Màu sắc"
            placeholderTextColor={colors.muted}
            style={styles.field}
          />
          <TextInput
            value={min}
            onChangeText={setMin}
            keyboardType="number-pad"
            placeholder="Giá từ (VND)"
            accessibilityLabel="Giá từ"
            placeholderTextColor={colors.muted}
            style={styles.field}
          />
          <TextInput
            value={max}
            onChangeText={setMax}
            keyboardType="number-pad"
            placeholder="Giá đến (VND)"
            accessibilityLabel="Giá đến"
            placeholderTextColor={colors.muted}
            style={styles.field}
          />
          {Boolean(invalid) && <Text style={styles.error}>{invalid}</Text>}
          <View style={styles.actions}>
            <Action label="Áp dụng" onPress={applyCriteria} />
            <Action label="Xóa bộ lọc" onPress={clearFilters} secondary />
          </View>
        </View>
      )}
      <Text style={styles.heading}>
        {result.data ? `${result.data.count} sản phẩm` : 'Sản phẩm'}
      </Text>
      <State
        loading={result.loading}
        error={result.error}
        retry={result.reload}
        empty={
          result.data?.count === 0 ? 'Không tìm thấy sản phẩm.' : undefined
        }
      />
      {result.data?.results.map((item) => (
        <ProductRow key={item.id} product={item} />
      ))}
      {result.data && (page > 1 || result.data.next) && (
        <View style={styles.actions}>
          <Action
            label="Trang trước"
            secondary
            disabled={page <= 1}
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
    </Screen>
  )
}
