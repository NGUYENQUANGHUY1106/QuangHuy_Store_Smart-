import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { colors } from '../constants/theme'

export default function RootLayout() {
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
    </>
  )
}
