import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { hapticError, hapticSuccess } from '@/utils/haptics'

import { get, post } from './client'
import type { IsoDate } from './types'

// api/Rota.Api/Contracts.cs: SwapDto. The requester (from) offers their date for the other officer's (to) date.
export type SwapStatus = 'Pending' | 'Accepted' | 'Declined' | 'Cancelled' | 'Expired'
export interface Swap {
  id: string; runId: string; periodName: string
  fromPersonId: string; fromName: string; fromDate: IsoDate
  toPersonId: string; toName: string; toDate: IsoDate
  note: string | null; status: SwapStatus; createdAt: string; warnings: string[]
}
export type SwapAction = 'accept' | 'decline' | 'cancel'

export const useSwaps = (enabled = true) => useQuery({ queryKey: ['swaps'], queryFn: () => get<Swap[]>('/api/swaps'), enabled })

/** Swaps change shifts and send notices: refresh all of them (what the web does). Not awaited: the button frees as soon as the server answers, the lists catch up behind it. */
function useRefreshAfterSwap() {
  const qc = useQueryClient()
  return () => Promise.all(['swaps', 'shifts', 'rota', 'notifications'].map(k => qc.invalidateQueries({ queryKey: [k] })))
}

export function useSwapAction() {
  const refresh = useRefreshAfterSwap()
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: SwapAction }) => post<void>(`/api/swaps/${id}/${action}`),
    onSuccess: hapticSuccess,
    onError: hapticError,
    onSettled: () => { void refresh() },   // also on error: the request may have been closed meanwhile
  })
}

export function useRequestSwap() {
  const refresh = useRefreshAfterSwap()
  return useMutation({
    mutationFn: (b: { runId: string; fromDate: IsoDate; toDate: IsoDate; note: string | null }) => post<Swap>('/api/swaps', b),
    onSuccess: hapticSuccess,
    onError: hapticError,
    onSettled: () => { void refresh() },
  })
}
