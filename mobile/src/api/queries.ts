import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { get, post } from './client'
import type { Me, Notifications, Period, PublishedRota, Shift } from './types'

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

export function useReadNotifications() {
  const qc = useQueryClient()
  const done = { onSettled: () => qc.invalidateQueries({ queryKey: ['notifications'] }) }
  return {
    readOne: useMutation({ mutationFn: (id: number) => post<void>(`/api/notifications/${id}/read`), ...done }),
    readAll: useMutation({ mutationFn: () => post<void>('/api/notifications/read-all'), ...done }),
  }
}
