import { useEffect, useRef, useState } from 'react'
import {
  BackHandler,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { WebView } from 'react-native-webview'
import { Action, State, styles } from './Ui'
import { colors } from '../constants/theme'
import { readStoreSession, type StoreSession } from '../hooks/useStoreSession'
import { storeNavigationUrl, webOrigin } from '../services/origin'

export function StoreBrowser({
  path,
  request,
  account,
  admin,
  visible,
  close,
  onSession,
  onArea,
}: {
  path: string
  request: string
  account: boolean
  admin: boolean
  visible: boolean
  close: () => void
  onSession: (session: StoreSession) => void
  onArea: (area: 'admin' | 'customer' | 'home') => void
}) {
  const uri = storeNavigationUrl(path, request)
  const browser = useRef<WebView<object>>(null)
  const [canGoBack, setCanGoBack] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (!visible) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (admin) close()
      else if (canGoBack && !account && browser.current)
        browser.current.goBack()
      else if (account) close()
      else return false
      return true
    })
    return () => back.remove()
  }, [account, admin, canGoBack, close, visible])

  function retry() {
    setError('')
    browser.current?.reload()
  }

  return (
    <View style={local.container}>
      {!admin && (
        <View style={local.bar}>
          {account ? (
            <Action label="Quay lại" onPress={close} secondary />
          ) : (
            canGoBack && (
              <Action
                label="Quay lại"
                onPress={() => browser.current?.goBack()}
                secondary
              />
            )
          )}
          <Text style={local.title}>{account ? 'Tài khoản' : 'Mua sắm'}</Text>
        </View>
      )}
      <State
        error={
          error ||
          (!uri
            ? 'Kiểm tra EXPO_PUBLIC_WEB_BASE_URL trong mobile/.env.'
            : undefined)
        }
        retry={error ? retry : undefined}
      />
      {uri &&
        (Platform.OS === 'web' ? (
          <Action
            label="Mở trong trình duyệt"
            onPress={() => {
              void Linking.openURL(uri)
            }}
          />
        ) : (
          <WebView<object>
            key={revision}
            ref={browser}
            source={{ uri }}
            style={local.container}
            applicationNameForUserAgent="QuangHuySportMobile"
            domStorageEnabled
            startInLoadingState
            allowsBackForwardNavigationGestures
            originWhitelist={['http://*', 'https://*']}
            allowFileAccess={false}
            mixedContentMode="never"
            setSupportMultipleWindows={false}
            onMessage={({ nativeEvent }) => {
              try {
                if (new URL(nativeEvent.url).origin !== webOrigin) return
                const message = nativeEvent.data
                if (visible) {
                  if (message === 'qhs.route.admin') return onArea('admin')
                  if (message === 'qhs.route.customer')
                    return onArea('customer')
                  if (message === 'qhs.route.home') return onArea('home')
                }
                const session = readStoreSession(message)
                if (session !== undefined) onSession(session)
              } catch {
                // Ignore messages with an invalid source.
              }
            }}
            onNavigationStateChange={(state) => setCanGoBack(state.canGoBack)}
            onShouldStartLoadWithRequest={({ url, navigationType }) => {
              if (url === 'about:blank') return true
              try {
                const next = new URL(url)
                if (
                  next.origin === webOrigin &&
                  !next.username &&
                  !next.password
                )
                  return true
                if (navigationType === 'click' && next.protocol === 'https:') {
                  void Linking.openURL(next.href).catch(() =>
                    setError('Không mở được liên kết.'),
                  )
                }
              } catch {
                return false
              }
              return false
            }}
            onLoadStart={() => setError('')}
            onError={() =>
              setError(
                'Không kết nối được cửa hàng. Kiểm tra địa chỉ và mạng Wi-Fi rồi thử lại.',
              )
            }
            onHttpError={({ nativeEvent }) => {
              if (nativeEvent.url === uri)
                setError(`Máy chủ trả lỗi HTTP ${nativeEvent.statusCode}.`)
            }}
            onContentProcessDidTerminate={retry}
            onRenderProcessGone={() => setRevision((value) => value + 1)}
          />
        ))}
    </View>
  )
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.canvas },
  bar: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.paper,
  },
  title: { ...styles.heading, fontSize: 17, flex: 1, textAlign: 'center' },
})
