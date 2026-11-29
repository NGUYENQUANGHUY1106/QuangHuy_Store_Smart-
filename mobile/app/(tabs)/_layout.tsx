import { Tabs, router, useGlobalSearchParams, usePathname } from 'expo-router'
import { Ionicons } from '@react-native-vector-icons/ionicons'
import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StoreBrowser } from '../../components/StoreBrowser'
import { colors } from '../../constants/theme'
import {
  StoreSessionContext,
  type StoreSession,
} from '../../hooks/useStoreSession'
import { storeRoute } from '../../utils/storeRoute'

const tabHeight = 56

export default function TabsLayout() {
  const current = usePathname()
  const { path, request } = useGlobalSearchParams<{
    path?: string
    request?: string
  }>()
  const inset = useSafeAreaInsets()
  const [session, setSession] = useState<StoreSession>(null)
  const [browserArea, setBrowserArea] = useState<{
    key: string
    admin: boolean
  }>()
  const [lastPage, setLastPage] = useState<{
    path: string
    request: string
    account: boolean
  }>()
  const account = current === '/more' && Boolean(path)
  const visible = current === '/store' || account
  const activePath = visible ? path || '/cart' : undefined
  const activeRequest = request || '0'
  const pageKey = `${activePath}:${activeRequest}`
  const admin = Boolean(
    visible &&
    (browserArea?.key === pageKey
      ? browserArea.admin
      : /^\/admin(?:[/?#]|$)/i.test(activePath || '')),
  )
  useEffect(() => {
    if (activePath)
      setLastPage({ path: activePath, request: activeRequest, account })
  }, [activePath, activeRequest, account])
  const close = useCallback(
    () => router.setParams({ path: '', request: '' }),
    [],
  )
  const page = activePath
    ? { path: activePath, request: activeRequest, account }
    : lastPage

  return (
    <StoreSessionContext.Provider value={session}>
      <View style={{ flex: 1 }}>
        <View
          style={{ flex: 1 }}
          collapsable={false}
          accessibilityElementsHidden={admin}
          importantForAccessibility={admin ? 'no-hide-descendants' : 'auto'}
        >
          <Tabs
            detachInactiveScreens={false}
            screenOptions={{
              tabBarActiveTintColor: colors.accent,
              tabBarInactiveTintColor: colors.muted,
              tabBarStyle: admin
                ? { display: 'none' }
                : { height: tabHeight + inset.bottom },
              headerTintColor: colors.ink,
            }}
          >
            <Tabs.Screen
              name="index"
              options={{
                title: 'Trang chủ',
                headerTitle: 'Quang Huy Sport',
                tabBarIcon: ({ color, size }) => (
                  <Ionicons name="home-outline" color={color} size={size} />
                ),
              }}
            />
            <Tabs.Screen
              name="catalog"
              options={{
                title: 'Tìm sản phẩm',
                tabBarIcon: ({ color, size }) => (
                  <Ionicons name="search-outline" color={color} size={size} />
                ),
              }}
            />
            <Tabs.Screen
              name="store"
              listeners={{
                tabPress: (event) => {
                  event.preventDefault()
                  router.navigate(storeRoute('/cart'))
                },
              }}
              options={{
                title: 'Giỏ hàng',
                tabBarIcon: ({ color, size }) => (
                  <Ionicons
                    name="bag-handle-outline"
                    color={color}
                    size={size}
                  />
                ),
              }}
            />
            <Tabs.Screen
              name="more"
              listeners={{
                tabPress: (event) => {
                  event.preventDefault()
                  router.navigate({
                    pathname: '/more',
                    params: { path: '', request: '' },
                  })
                },
              }}
              options={{
                title: 'Tài khoản',
                tabBarIcon: ({ color, size }) => (
                  <Ionicons
                    name="person-circle-outline"
                    color={color}
                    size={size}
                  />
                ),
              }}
            />
          </Tabs>
        </View>
        {page && (
          <View
            pointerEvents={visible ? 'auto' : 'none'}
            accessibilityElementsHidden={!visible}
            importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
            style={[
              StyleSheet.absoluteFill,
              {
                top: inset.top,
                bottom: admin ? inset.bottom : tabHeight + inset.bottom,
                opacity: visible ? 1 : 0,
              },
            ]}
          >
            <StoreBrowser
              {...page}
              admin={admin}
              visible={visible}
              close={close}
              onSession={setSession}
              onArea={(area) => {
                if (area === 'home') router.navigate('/')
                else setBrowserArea({ key: pageKey, admin: area === 'admin' })
              }}
            />
          </View>
        )}
      </View>
    </StoreSessionContext.Provider>
  )
}
