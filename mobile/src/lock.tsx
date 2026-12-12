import * as LocalAuthentication from 'expo-local-authentication'
import * as SecureStore from 'expo-secure-store'
import { useCallback, useEffect, useRef } from 'react'
import { Alert, AppState } from 'react-native'

import { session } from '@/api/session'
import { createStore } from '@/utils/store'

// App lock (plan, "App lock"): the phone's own screen lock, asked on cold start and after 5 minutes in the background.
const AWAY_MS = 5 * 60 * 1000
const ENABLED_KEY = 'rota.lock.enabled'
const NOTICE_KEY = 'rota.lock.notice'

/** locked: the Locked screen is up. covered: backgrounded, so the app switcher only sees the logo. */
export const lockState = createStore({ locked: false, covered: false, enabled: true })

export async function setLockEnabled(on: boolean) {
  lockState.set({ ...lockState.get(), enabled: on })
  await SecureStore.setItemAsync(ENABLED_KEY, on ? '1' : '0')
  if (on) await warnIfNoScreenLock()
}

let authenticating = false
export async function unlock() {
  if (authenticating) return
  authenticating = true
  try {
    if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) {
      lockState.set({ ...lockState.get(), locked: false })
      return
    }
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock Rota-OC',
      disableDeviceFallback: false,
    })
    if (r.success) lockState.set({ ...lockState.get(), locked: false })
  } finally {
    authenticating = false
  }
}

async function warnIfNoScreenLock() {
  if ((await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE) return
  if ((await SecureStore.getItemAsync(NOTICE_KEY)) === '1') return
  await SecureStore.setItemAsync(NOTICE_KEY, '1')
  Alert.alert('Set a screen lock', 'Set a screen lock on your phone to protect Rota-OC.')
}

/** Mount once under the root layout. */
export function useAppLock() {
  const { ready, signedIn } = session.useValue()
  const started = useRef(false)
  const awaySince = useRef<number | null>(null)

  const lockNow = useCallback(async () => {
    if (!lockState.get().enabled || !session.get().signedIn) return
    if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) return
    lockState.set({ ...lockState.get(), locked: true })
    void unlock()
  }, [])

  // Cold start while signed in: read the switch, then ask once.
  useEffect(() => {
    if (!ready || started.current) return
    started.current = true
    void (async () => {
      const stored = await SecureStore.getItemAsync(ENABLED_KEY)
      lockState.set({ ...lockState.get(), enabled: stored !== '0' })
      if (signedIn) await lockNow()
    })()
  }, [ready, signedIn, lockNow])

  // First sign-in on this phone: lock is on by default, so tell the officer if it cannot work.
  useEffect(() => {
    if (ready && signedIn && started.current) void warnIfNoScreenLock()
  }, [ready, signedIn])

  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (authenticating) return   // the system prompt itself makes the app inactive
      if (next === 'active') {
        lockState.set({ ...lockState.get(), covered: false })
        if (awaySince.current !== null && Date.now() - awaySince.current > AWAY_MS) void lockNow()
        awaySince.current = null
      } else {
        lockState.set({ ...lockState.get(), covered: true })
        if (next === 'background') awaySince.current ??= Date.now()
      }
    })
    return () => sub.remove()
  }, [lockNow])

  // Signed out: nothing to lock.
  useEffect(() => {
    if (ready && !signedIn) lockState.set({ ...lockState.get(), locked: false })
  }, [ready, signedIn])
}
