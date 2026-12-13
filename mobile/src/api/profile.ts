import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as Crypto from 'expo-crypto'
import * as LocalAuthentication from 'expo-local-authentication'
import * as SecureStore from 'expo-secure-store'

import { hapticError, hapticSuccess } from '@/utils/haptics'

import { PATIENT_GC } from './cache'
import { ApiError, get, post, put } from './client'
import { BIOMETRIC_KEY, BIOMETRIC_MARKER } from './session'
import type { IsoDate } from './types'

// api/Rota.Api/Contracts.cs: ProfileInput, ProfileDto (mirrors web/src/api.ts). The query key starts with "etap" so it is never
// written to the offline cache (api/cache.ts).
export interface ProfileInput {
  fullName: string | null; icNo: string | null; jawatan: string | null; gred: string | null; tarikhPewartaanPakar: IsoDate | null
  unitTempatBertugas: string | null; alamatRumah: string | null; jarakKm: number | null; noGaji: string | null
  noTelefonPejabat: string | null; noTelefonBimbit: string | null; noAkaunBank: string | null; namaCawanganBank: string | null
}
export interface EtapProfile extends ProfileInput { email: string | null; verified: boolean; verifiedAt: string | null; missing: string[] }

export const useProfile = (enabled: boolean) =>
  useQuery({ queryKey: ['etap-profile'], queryFn: () => get<EtapProfile>('/api/profile'), enabled, gcTime: PATIENT_GC, staleTime: 0 })

/** Field errors the server sent ({ icNo: "..." }), for showing under the fields. */
export const fieldErrors = (e: Error | null): Record<string, string> => {
  const errors = e instanceof ApiError ? (e.data?.errors as Record<string, string[]> | undefined) : undefined
  return Object.fromEntries(Object.entries(errors ?? {}).map(([k, v]) => [k, v.join(' ')]))
}

export function useSaveProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (p: ProfileInput) => put<EtapProfile>('/api/profile', p),
    onSuccess: p => { hapticSuccess(); qc.setQueryData(['etap-profile'], p); void qc.invalidateQueries({ queryKey: ['etap'] }) },
    onError: hapticError,
  })
}

// ---- Fingerprint / Face ID verification ----
// The server cannot trust a biometric check done on the phone, so the phone holds a random key that only the biometric prompt
// releases (SecureStore requireAuthentication). The server keeps its hash for this device.

const keyOpts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY, requireAuthentication: true, authenticationPrompt: 'Verify your ETAP profile' }

/** "Fingerprint" or "Face ID", or null when the phone has no biometrics enrolled (the password path is used then). */
export async function biometricName(): Promise<string | null> {
  if (!(await LocalAuthentication.hasHardwareAsync()) || !(await LocalAuthentication.isEnrolledAsync())) return null
  const types = await LocalAuthentication.supportedAuthenticationTypesAsync()
  return types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION) && !types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT) ? 'Face ID' : 'Fingerprint'
}

/** Whether a key is stored (the marker is readable without a prompt). */
export const hasBiometricKey = () => SecureStore.getItemAsync(BIOMETRIC_MARKER).then(v => v === '1', () => false)
export const dropBiometricKey = async () => {
  await SecureStore.deleteItemAsync(BIOMETRIC_KEY).catch(() => {})
  await SecureStore.deleteItemAsync(BIOMETRIC_MARKER).catch(() => {})
}

/** Shows the system prompt. Null when the user cancelled or the key is gone; throws on other failures. */
export async function readBiometricKey(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(BIOMETRIC_KEY, keyOpts)
  } catch (e) {
    if (/cancel|dismiss|user_cancel|negative/i.test(String(e instanceof Error ? `${e.message} ${(e as { code?: string }).code ?? ''}` : e))) return null
    throw e
  }
}

export const newBiometricKey = () => Array.from(Crypto.getRandomBytes(32), b => b.toString(16).padStart(2, '0')).join('')

export async function storeBiometricKey(key: string) {
  await SecureStore.setItemAsync(BIOMETRIC_KEY, key, keyOpts)
  await SecureStore.setItemAsync(BIOMETRIC_MARKER, '1', { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })
}

export function useVerifyProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { confirm: boolean; password?: string; biometricKey?: string }) => post<EtapProfile>('/api/profile/verify', body),
    onSuccess: p => { hapticSuccess(); qc.setQueryData(['etap-profile'], p); void qc.invalidateQueries({ queryKey: ['etap'] }) },
    onError: hapticError,
  })
}
