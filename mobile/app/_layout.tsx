import { Stack, useGlobalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { colors } from '../constants/theme'
import { NativeShoppingAssistant } from '../components/NativeShoppingAssistant'

export default function RootLayout() {
  const { path } = useGlobalSearchParams<{ path?: string }>()
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerTintColor: colors.ink,
          contentStyle: { backgroundColor: colors.canvas },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="products/[slug]"
          options={{ title: 'Chi tiết sản phẩm' }}
        />
      </Stack>
      <NativeShoppingAssistant
        visible={!/^\/admin(?:[/?#]|$)/i.test(path ?? '')}
      />
    </>
  )
}
