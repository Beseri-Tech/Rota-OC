import * as SecureStore from 'expo-secure-store'

import { createStore } from '@/utils/store'

import type { TokenResponse } from './types'

// Tokens live only in SecureStore (Keychain / Keystore), never in backups or on another phone.
const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
const K = { access: 'rota.access', refresh: 'rota.refresh', must: 'rota.must', biometric: 'rota.profile.key', biometricSet: 'rota.profile.key.set' }
/** SecureStore name of the fingerprint-protected key that verifies the ETAP profile (src/api/profile.ts). Deleted on sign-out. */
export const BIOMETRIC_KEY = K.biometric
/** Plain marker that the key above exists (reading the key itself shows the biometric prompt). */
export const BIOMETRIC_MARKER = K.biometricSet

export interface SessionState { ready: boolean; signedIn: boolean; mustChangePassword: boolean }
export const session = createStore<SessionState>({ ready: false, signedIn: false, mustChangePassword: false })

let accessToken: string | null = null
let refreshToken: string | null = null
const wipeHandlers: (() => void | Promise<void>)[] = []

/** Register something to clear on sign-out (query cache, encrypted database). */
export const onWipe = (fn: () => void | Promise<void>) => void wipeHandlers.push(fn)
export const getAccessToken = () => accessToken
export const getRefreshToken = () => refreshToken

/** Reads SecureStore once at launch. The root layout renders nothing until `ready`, so Sign in never flashes. */
export async function loadSession() {
  try {
    accessToken = await SecureStore.getItemAsync(K.access, opts)
    refreshToken = await SecureStore.getItemAsync(K.refresh, opts)
    const must = (await SecureStore.getItemAsync(K.must, opts)) === '1'
    session.set({ ready: true, signedIn: !!refreshToken, mustChangePassword: !!refreshToken && must })
  } catch {
    session.set({ ready: true, signedIn: false, mustChangePassword: false })
  }
}

export async function saveTokens(t: TokenResponse) {
  accessToken = t.accessToken
  refreshToken = t.refreshToken
  await SecureStore.setItemAsync(K.access, t.accessToken, opts)
  await SecureStore.setItemAsync(K.refresh, t.refreshToken, opts)
  await SecureStore.setItemAsync(K.must, t.mustChangePassword ? '1' : '0', opts)
  session.set({ ready: true, signedIn: true, mustChangePassword: t.mustChangePassword })
}

/** Signed out (sign-out button, or 401 on refresh): forget tokens and wipe all local data. */
export async function clearSession() {
  accessToken = refreshToken = null
  session.set({ ready: true, signedIn: false, mustChangePassword: false })
  await Promise.all(Object.values(K).map(k => SecureStore.deleteItemAsync(k, opts).catch(() => {})))
  await Promise.all(wipeHandlers.map(async fn => { try { await fn() } catch { /* keep wiping */ } }))
}
