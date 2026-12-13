import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { get, post, put } from './client'
import type { Entries, Holiday, LeaveRules, Me, Notifications, Period, PersonProfile, PublishedRota, Shift } from './types'

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => get<Me>('/api/auth/me') })

export const useShifts = (personId: string | null | undefined) =>
  useQuery({
    queryKey: ['shifts', personId],
    queryFn: () => get<Shift[]>(`/api/people/${personId}/shifts`),
    enabled: !!personId,
  })

export const usePeriods = () => useQuery({ queryKey: ['periods'], queryFn: () => get<Period[]>('/api/periods') })

export const useRota = (periodId: string | undefined) =>
  useQuery({
    queryKey: ['rota', periodId],
    queryFn: () => get<PublishedRota>(`/api/periods/${periodId}/rota`),
    enabled: !!periodId,
  })

export const useNotifications = () =>
  useQuery({ queryKey: ['notifications'], queryFn: () => get<Notifications>('/api/notifications') })

// ---- My Leave ----
export const useEntries = (personId: string | null | undefined, periodId: string | undefined) =>
  useQuery({
    queryKey: ['entries', personId, periodId],
    queryFn: () => get<Entries>(`/api/people/${personId}/entries?periodId=${periodId}`),
    enabled: !!personId && !!periodId,
  })

/** Caps change as others save: always refetch when the screen opens or is focused, and every 30 s while `poll`. */
export const useLeaveRules = (periodId: string | undefined, personId: string | null | undefined, poll = false) =>
  useQuery({
    queryKey: ['leaveRules', periodId, personId],
    queryFn: () => get<LeaveRules>(`/api/periods/${periodId}/leave-rules?personId=${personId}`),
    enabled: !!periodId && !!personId,
    staleTime: 0,
    refetchInterval: poll ? 30_000 : false,
  })

export const useHolidays = (from: string | undefined, to: string | undefined) =>
  useQuery({
    queryKey: ['holidays', from, to],
    queryFn: () => get<Holiday[]>(`/api/holidays?from=${from}&to=${to}`),
    enabled: !!from && !!to,
  })

export const usePerson = (personId: string | null | undefined) =>
  useQuery({ queryKey: ['person', personId], queryFn: () => get<PersonProfile>(`/api/people/${personId}`), enabled: !!personId })

/** Replaces the whole set; send the `revision` you last got. 409 code "stale" carries the saved entries (ApiError.data.entries). */
export function useSaveEntries(personId: string | null | undefined, periodId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: Entries) => put<Entries>(`/api/people/${personId}/entries?periodId=${periodId}`, body),
    onSuccess: data => qc.setQueryData(['entries', personId, periodId], data),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['leaveRules', periodId] }) },
  })
}

export function useReadNotifications() {
  const qc = useQueryClient()
  const done = { onSettled: () => { void qc.invalidateQueries({ queryKey: ['notifications'] }) } }
  return {
    readOne: useMutation({ mutationFn: (id: number) => post<void>(`/api/notifications/${id}/read`), ...done }),
    readAll: useMutation({ mutationFn: () => post<void>('/api/notifications/read-all'), ...done }),
  }
}
