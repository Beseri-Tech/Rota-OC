import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert } from 'react-native'

import { hapticError, hapticSuccess } from '@/utils/haptics'

import { PATIENT_GC } from './cache'
import { del, get, post, put } from './client'
import type { IsoDate } from './types'

// api/Rota.Api/Contracts.cs: CaseInput / CaseDto (mirrors web/src/api.ts). Times are "HH:mm:ss".
// Patient data: query keys start with "case"/"etap" so cache.ts never writes them to disk.
export interface CaseInput {
  date: IsoDate; timeStart: string; timeFinish: string; onCallDate: IsoDate | null
  patientName: string; patientIdNo: string; underlyingCondition: string | null; gender: string; age: string | null; race: string | null
  referralSource: string | null; department: string | null; diagnosis: string | null; management: string | null; plan: string | null
  officerId: string | null; taggers: string | null; dsaName: string | null; dsaStatus: string | null; confidential: boolean
  spokenTo: string | null; seenBy: string | null
  caseType: 'TRAUMA' | 'NON-TRAUMA' | null; presentation: string | null
  investigations: string | null; prescription: string | null
  edZone: 'GREEN' | 'YELLOW' | 'RED' | null
}
export interface OnCallCase extends Omit<CaseInput, 'onCallDate' | 'officerId'> {
  id: string; personId: string; officer: string; recordedBy: string; onCallDate: IsoDate; minutes: number; canEdit: boolean
  canShare: boolean; updatedAt: string
}

export const RACES = ['MALAY', 'CHINESE', 'INDIAN', 'SIAMESE']
export const REFERRALS = ['ED', 'WARD', 'OT', 'OSCC', 'FORENSIC/MORTUARY']
export const DSA_STATUSES = ['CALLED AND ATTENDED', 'CALLED BUT FTA', 'CALLED BUT NO ANSWER', 'NOT BEEN CALLED']
export const INVESTIGATIONS = ['X-RAY', 'OPG', 'PA SKULL', 'CT', 'FBC', 'RBS', 'RP', 'COAGULATION PROFILE']

/** All of one officer's cases for a month (yyyy-MM, by on-call date). */
export const useCases = (month: string, personId: string | null | undefined) =>
  useQuery({
    queryKey: ['cases', month, personId],
    queryFn: () => get<OnCallCase[]>(`/api/cases?month=${month}&personId=${personId}`),
    enabled: !!personId,
    gcTime: PATIENT_GC,
    staleTime: 0,
  })

/** The passover text is built on the phone; this records that it was shared (audit log). Fire and forget: a failure is not shown. */
export const auditPassover = (id: string) => { void post<void>(`/api/cases/${id}/whatsapp/shared`).catch(() => {}) }

export function useSaveCase(editingId?: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: CaseInput) => {
      if (editingId) { await put<void>(`/api/cases/${editingId}`, body); return editingId }
      return (await post<{ id: string }>('/api/cases', body)).id
    },
    onSuccess: hapticSuccess,
    onError: hapticError,
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['cases'] }) },
  })
}

export function useDeleteCase() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => del<void>(`/api/cases/${id}`),
    onMutate: async id => {
      await qc.cancelQueries({ queryKey: ['cases'] })
      const prev = qc.getQueriesData<OnCallCase[]>({ queryKey: ['cases'] })
      qc.setQueriesData<OnCallCase[]>({ queryKey: ['cases'] }, old => old?.filter(c => c.id !== id))
      return { prev }
    },
    onSuccess: hapticSuccess,
    onError: (e, _id, ctx) => {
      ctx?.prev.forEach(([key, data]) => qc.setQueryData(key, data))
      hapticError()
      Alert.alert('Could not remove', e.message)
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['cases'] }) },
  })
}
