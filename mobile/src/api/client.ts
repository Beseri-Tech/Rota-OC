import * as Application from 'expo-application'
import { fetch as expoFetch } from 'expo/fetch'
import { Platform } from 'react-native'

import { createStore } from '@/utils/store'

import { clearSession, getAccessToken, getRefreshToken, saveTokens } from './session'
import type { TokenResponse } from './types'

export const API = (process.env.EXPO_PUBLIC_API_URL ?? 'https://rota-staging-api.zogami.uk').replace(/\/+$/, '')
/** The website, for things the app doesn't do yet (Help, entering leave). */
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://rota-staging.zogami.uk').replace(/\/+$/, '')
export const appVersion = Application.nativeApplicationVersion ?? '0.0.0'

/** Which fetch normal API calls use. Native (React Native's) by default; the Connection test screen can switch it. Not persisted. */
export const fetchImpl = createStore<'native' | 'expo'>('native')

/** True once the API answered 426 update-required: the root layout then shows the update screen. */
export const updateRequired = createStore(false)

export class ApiError extends Error {
  /** code and data come from the ProblemDetails body (for example code "stale" with the current entries). */
  constructor(public status: number, message: string, public code?: string, public data?: Record<string, unknown>) { super(message) }
}

async function problemMessage(res: Response): Promise<{ message: string; code?: string; data?: Record<string, unknown> }> {
  try {
    const p = await res.json()
    if (p.errors) return { message: Object.values(p.errors as Record<string, string[]>).flat().join(' '), code: p.code, data: p }
    return { message: p.detail ?? p.title ?? res.statusText, code: p.code, data: p }
  } catch {
    return { message: res.status === 401 ? 'Please sign in again.' : res.statusText || `Request failed (${res.status})` }
  }
}

/** Every API call gives up after this long. Uploads and the ETAP PDF use their own fetch and have no limit. */
const TIMEOUT_MS = 30_000
/** Sign-in and token refresh: a little over the server's 60 s connection-pool wait, so at peak the server answers first. */
const AUTH_TIMEOUT_MS = 65_000
const TIMEOUT_MESSAGE = "Couldn't reach the server. Check your connection and try again."

/** Runs fn with an abort signal that fires after TIMEOUT_MS; a timeout becomes an ApiError with code "timeout". */
async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms = TIMEOUT_MS): Promise<T> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  try {
    return await fn(ctl.signal)
  } catch (e) {
    if (ctl.signal.aborted) throw new ApiError(0, TIMEOUT_MESSAGE, 'timeout')
    throw e
  } finally {
    clearTimeout(timer)
  }
}

async function send(method: string, path: string, body: unknown, token: string | null, signal: AbortSignal) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-App-Version': appVersion,
    'X-App-Platform': Platform.OS,
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  const doFetch = fetchImpl.get() === 'expo' ? (expoFetch as unknown as typeof fetch) : fetch
  return doFetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal })
}

/** One refresh at a time: concurrent 401s share the same in-flight call. */
let refreshing: Promise<boolean> | null = null
function refresh(): Promise<boolean> {
  refreshing ??= withTimeout(async signal => {
    const rt = getRefreshToken()
    if (!rt) return false
    const res = await send('POST', '/api/auth/token/refresh', { refreshToken: rt }, null, signal)
    if (res.status === 401) {
      await clearSession()
      return false
    }
    if (!res.ok) throw new ApiError(res.status, (await problemMessage(res)).message)
    await saveTokens((await res.json()) as TokenResponse)
    return true
  }, AUTH_TIMEOUT_MS).finally(() => { refreshing = null })
  return refreshing
}

function request<T>(method: string, path: string, body?: unknown, auth = true, ms = TIMEOUT_MS): Promise<T> {
  return withTimeout(signal => attempt<T>(method, path, body, auth, signal), ms)
}

async function attempt<T>(method: string, path: string, body: unknown, auth: boolean, signal: AbortSignal): Promise<T> {
  let res = await send(method, path, body, auth ? getAccessToken() : null, signal)
  if (res.status === 401 && auth && (await refresh())) res = await send(method, path, body, getAccessToken(), signal)
  if (!res.ok) {
    const { message, code, data } = await problemMessage(res)
    if (res.status === 426 && code === 'update-required') updateRequired.set(true)
    throw new ApiError(res.status, message, code, data)
  }
  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export const get = <T>(path: string) => request<T>('GET', path)
export const put = <T>(path: string, body: unknown) => request<T>('PUT', path, body)
export const post =<T>(path: string, body: unknown = {}) => request<T>('POST', path, body)
export const del = <T>(path: string) => request<T>('DELETE', path)

export async function signIn(email: string, password: string) {
  const t = await request<TokenResponse>(
    'POST', '/api/auth/token',
    { email, password, platform: Platform.OS, appVersion },
    false,
    AUTH_TIMEOUT_MS,
  )
  await saveTokens(t)
}

/** Server revoke is best effort: the phone signs out either way. */
export async function signOut() {
  try { await request<void>('POST', '/api/auth/token/revoke') } catch { /* offline or already revoked */ }
  await clearSession()
}

/** Changes the password, then signs in again: the server revokes the old device when the password changes. */
export async function changePassword(email: string, currentPassword: string, newPassword: string) {
  await post('/api/auth/change-password', { currentPassword, newPassword })
  await signIn(email, newPassword)
}
