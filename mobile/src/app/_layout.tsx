import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { useColorScheme } from 'react-native'

import { appVersion, updateRequired } from '@/api/client'
import { CACHE_MAX_AGE, persister, queryClient, shouldDehydrateMutation, shouldDehydrateQuery } from '@/api/cache'
import { loadSession, session } from '@/api/session'
import { LockOverlay, UpdateRequired } from '@/components/overlays'
import { sheetOptions } from '@/components/tab-stack'
import { useAppLock } from '@/lock'
import { PushHandler } from '@/push'
import { loadAppearance } from '@/theme'

SplashScreen.preventAutoHideAsync()
void loadSession()
void loadAppearance()

export default function RootLayout() {
  const dark = useColorScheme() === 'dark'
  const { ready, signedIn, mustChangePassword } = session.useValue()
  const mustUpdate = updateRequired.useValue()
  useAppLock()

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync()
  }, [ready])

  // Wait for SecureStore before choosing Sign in or the tabs, so nothing flashes.
  if (!ready) return null

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister, maxAge: CACHE_MAX_AGE, buster: appVersion, dehydrateOptions: { shouldDehydrateQuery, shouldDehydrateMutation } }}
      // The saved Inbox and swaps may predate a push that arrived while the app was closed: reload them, however fresh.
      onSuccess={() => { for (const key of ['notifications', 'swaps']) void queryClient.invalidateQueries({ queryKey: [key] }) }}>
      <ThemeProvider value={dark ? DarkTheme : DefaultTheme}>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="sign-in" />
          </Stack.Protected>
          <Stack.Protected guard={signedIn && mustChangePassword}>
            <Stack.Screen name="change-password" />
          </Stack.Protected>
          <Stack.Protected guard={signedIn && !mustChangePassword}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="day/[date]" options={sheetOptions} />
            <Stack.Screen name="swap/new" options={{ presentation: 'modal', headerShown: true, title: 'Ask for a swap', headerShadowVisible: false }} />
          </Stack.Protected>
        </Stack>
        {signedIn && !mustChangePassword ? <PushHandler /> : null}
        {signedIn ? <LockOverlay /> : null}
        {mustUpdate ? <UpdateRequired /> : null}
      </ThemeProvider>
    </PersistQueryClientProvider>
  )
}
