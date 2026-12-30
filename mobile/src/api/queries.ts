import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { get, post, put } from './client'
import type { Entries, Holiday, LeaveRules, Me, Notifications, Period, PersonPlace, PersonProfile, PublishedRota, Shift, TimetableMonth, TimetableRange } from './types'

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => get<Me>('/api/auth/me') })

export const useShifts = (personId: string | null | undefined) =>
  useQuery({
    queryKey: ['shifts', personId],
    queryFn: () => get<Shift[]>(`/api/people/${personId}/shifts`),
    enabled: !!personId,
  })

/** Every rota's published shifts for the given months (YYYY-MM), for Home's on-call cards. */
export const useTimetable = (months: string[]) =>
  useQuery({ queryKey: ['timetable', ...months], queryFn: () => Promise.all(months.map(m => get<TimetableMonth>(`/api/timetable?month=${m}`))) })
/** Home's on call now: three days, keyed by today so a new day fetches again. */
export const useOnCallNow = (today: string, enabled = true) =>
  useQuery({ queryKey: ['oncall-now', today], queryFn: () => get<TimetableRange>('/api/oncall/now'), enabled })

/** A person's clinic and department; it rarely changes, so kept for a day. */
export const usePersonPlace = (personId: string | null | undefined) =>
  useQuery({ queryKey: ['place', personId], queryFn: () => get<PersonPlace>(`/api/people/${personId}/place`), enabled: !!personId, staleTime: 86_400_000 })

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
    // The server marks this period's "leave open" notices read on a save.
    onSettled: () => { for (const key of [['leaveRules', periodId], ['notifications']]) void qc.invalidateQueries({ queryKey: key }) },
  })
}

/** Marks read in the cache first (tab and icon badges follow it), then tells the server; rolls back on error. */
export function useReadNotifications() {
  const qc = useQueryClient()
  const key = ['notifications']
  const optimistic = (change: (n: Notifications, id?: number) => Notifications) => ({
    onMutate: async (id?: number) => {
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<Notifications>(key)
      qc.setQueryData<Notifications>(key, old => old && change(old, id))
      return { prev }
    },
    onError: (_e: Error, _id: number | undefined, ctx?: { prev?: Notifications }) => qc.setQueryData(key, ctx?.prev),
    onSettled: () => { void qc.invalidateQueries({ queryKey: key }) },
  })
  return {
    readOne: useMutation({
      mutationFn: (id: number) => post<void>(`/api/notifications/${id}/read`),
      ...optimistic((n, id) => ({
        items: n.items.map(x => (x.id === id ? { ...x, read: true } : x)),
        unread: n.items.some(x => x.id === id && !x.read) ? Math.max(0, n.unread - 1) : n.unread,
      })),
    }),
    readAll: useMutation({
      mutationFn: () => post<void>('/api/notifications/read-all'),
      ...optimistic(n => ({ items: n.items.map(x => ({ ...x, read: true })), unread: 0 })),
    }),
  }
}
