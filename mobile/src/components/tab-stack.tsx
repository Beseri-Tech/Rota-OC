import { Stack } from 'expo-router'
import type { ReactNode } from 'react'

import { useTheme } from '@/theme'

/** The Stack each tab holds: large title on the first screen, plain back button on pushed ones. */
/** headerShown false: the first screen draws its own header (Home's greeting). */
export function TabStack({ title, headerShown = true, children }: { title: string; headerShown?: boolean; children?: ReactNode }) {
  const t = useTheme()
  return (
    <Stack
      screenOptions={{
        headerLargeTitleEnabled: true,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: t.appBg },
        headerTitleStyle: { color: t.ink },
        headerLargeStyle: { backgroundColor: t.appBg },
        headerLargeTitleStyle: { color: t.ink },
        headerTintColor: t.brand,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: t.appBg },
      }}>
      <Stack.Screen name="index" options={{ title, headerShown }} />
      {children}
    </Stack>
  )
}

/** Options for a pushed screen with a normal header. */
export const pageOptions = (title: string) => ({ title, headerLargeTitleEnabled: false })

/** Options for a form sheet (day detail). */
export const sheetOptions = (title: string) => ({
  title,
  presentation: 'formSheet' as const,
  sheetGrabberVisible: true,
  sheetAllowedDetents: [0.4, 0.8],
  headerShown: false,
})
