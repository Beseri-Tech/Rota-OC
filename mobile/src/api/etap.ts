import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Directory, File, Paths } from 'expo-file-system'
import * as SecureStore from 'expo-secure-store'
import { fetch } from 'expo/fetch'

import { hapticError, hapticSuccess } from '@/utils/haptics'

import { PATIENT_GC } from './cache'
import { API, appVersion, get, put } from './client'
import { getAccessToken, onWipe } from './session'
import type { IsoDate } from './types'

// api/Rota.Api/Contracts.cs: Etap* (mirrors web/src/api.ts). Times are "HH:mm:ss".
export interface EtapRowInput { date: IsoDate; fromDate: IsoDate; fromTime: string; toDate: IsoDate; toTime: string }
export type EtapDayType = 'Working' | 'Rest' | 'Holiday'
export interface EtapRow extends EtapRowInput {
  minutes: number; dayType: EtapDayType; holidayName: string | null; caseMinutes: number; caseCount: number
  category: string; inRota: boolean; rotaOfficer: { personId: string; name: string } | null
}
export interface EtapLine { category: string; label: string; days: number; rate: number; amount: number }
export interface SuratArahan { id: string; documentId: string; fileName: string; effectiveFrom: IsoDate; reference: string | null; createdAt: string }
export interface EtapClaim {
  month: string; profileVerified: boolean; specialist: boolean; rows: EtapRow[]; rotaDates: IsoDate[]; lines: EtapLine[]
  totalDays: number; totalAmount: number; patients: { date: IsoDate }[]; suratArahan: SuratArahan | null; saved: boolean
  unclaimedRotaRows: EtapRowInput[]
  restDates: IsoDate[]
}

export const useEtap = (month: string, enabled: boolean) =>
  useQuery({ queryKey: ['etap', month], queryFn: () => get<EtapClaim>(`/api/etap?month=${month}`), enabled, gcTime: PATIENT_GC, staleTime: 0 })

export function useSaveEtap(month: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (rows: EtapRowInput[]) => put<EtapClaim>(`/api/etap?month=${month}`, { rows }),
    onSuccess: c => { hapticSuccess(); qc.setQueryData(['etap', month], c) },
    onError: hapticError,
  })
}

/** Downloads the filled-in ETAP PDF to the cache folder and returns its uri. The PDF is built on request and never stored by the server. */
export async function downloadEtapPdf(month: string): Promise<string> {
  await get('/api/auth/me')   // refreshes an expired token first: the raw fetch below does not retry
  const res = await fetch(`${API}/api/etap/pdf?month=${month}`, {
    headers: { Authorization: `Bearer ${getAccessToken()}`, 'X-App-Version': appVersion },
  })
  if (!res.ok) {
    let message = 'Could not make the PDF.'
    try { const p = await res.json(); message = p.detail ?? p.title ?? message } catch { /* keep default */ }
    throw new Error(message)
  }
  deleteEtapPdfs()
  const file = new File(Paths.cache, `ETAP ${month}.pdf`)
  file.create()
  await file.write(new Uint8Array(await res.arrayBuffer()))
  return file.uri
}

const FOLDER_KEY = 'rota.etap.folder'

/**
 * Android: copies the PDF into a folder the officer picks (the picker opens at the last folder used) and returns the file
 * name, or null when they cancel. iOS has no shared folders: callers share instead, where "Save to Files" is the way.
 */
export async function saveEtapPdfToPhone(month: string): Promise<string | null> {
  const cached = new File(await downloadEtapPdf(month))
  try {
    const last = (await SecureStore.getItemAsync(FOLDER_KEY)) ?? undefined
    let dir: Directory
    try { dir = await Directory.pickDirectoryAsync(last) } catch { return null }   // cancelled
    await SecureStore.setItemAsync(FOLDER_KEY, dir.uri)
    const name = `ETAP ${month}.pdf`
    await dir.createFile(name, 'application/pdf').write(await cached.bytes())
    return name
  } finally {
    deleteEtapPdfs()
  }
}

/** The PDF lists patients: keep at most the last one shared, and none after sign-out. */
export function deleteEtapPdfs() {
  for (const f of Paths.cache.list()) if (f instanceof File && /^ETAP .*\.pdf$/.test(f.name)) f.delete()
}
onWipe(deleteEtapPdfs)
