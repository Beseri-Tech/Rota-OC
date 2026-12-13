import * as Application from 'expo-application'
import { fetch } from 'expo/fetch'
import { Platform } from 'react-native'

import { createStore } from '@/utils/store'

import { clearSession, getAccessToken, getRefreshToken, saveTokens } from './session'
import type { TokenResponse } from './types'

export const API = (process.env.EXPO_PUBLIC_API_URL ?? 'https://rota-staging-api.zogami.uk').replace(/\/+$/, '')
/** The website, for things the app doesn't do yet (Help, entering leave). */
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://rota-staging.zogami.uk').replace(/\/+$/, '')
export const appVersion = Application.nativeApplicationVersion ?? '0.0.0'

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

async function send(method: string, path: string, body: unknown, token: string | null) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-App-Version': appVersion,
    'X-App-Platform': Platform.OS,
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  return fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

/** One refresh at a time: concurrent 401s share the same in-flight call. */
let refreshing: Promise<boolean> | null = null
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const rt = getRefreshToken()
    if (!rt) return false
    const res = await send('POST', '/api/auth/token/refresh', { refreshToken: rt }, null)
    if (res.status === 401) {
      await clearSession()
      return false
    }
    if (!res.ok) throw new ApiError(res.status, (await problemMessage(res)).message)
    await saveTokens((await res.json()) as TokenResponse)
    return true
  })().finally(() => { refreshing = null })
  return refreshing
}

async function request<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
  let res = await send(method, path, body, auth ? getAccessToken() : null)
  if (res.status === 401 && auth && (await refresh())) res = await send(method, path, body, getAccessToken())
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
