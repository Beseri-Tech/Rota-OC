import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { del, get, post } from './client'
import { type PickedFile, uploadLeaveDocument } from './documents'
import { hapticError, hapticSuccess } from '@/utils/haptics'

export type LeaveKind = 'Trip' | 'Cr' | 'Relief' | 'Other'
export type LeaveRequestStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled' | 'Removed'

export const LEAVE_KINDS: { value: LeaveKind; label: string }[] = [
  { value: 'Trip', label: 'Trip' },
  { value: 'Cr', label: 'CR' },
  { value: 'Relief', label: 'Relief duty' },
  { value: 'Other', label: 'Other' },
]
export const kindLabel = (k: LeaveKind) => LEAVE_KINDS.find(x => x.value === k)?.label ?? k

/** One date range of the officer's, as GET /api/leave-requests/mine returns it. decisionNote is the admin's reason (in-app only). */
export interface LeaveRequestRange {
  id: string; requestId: string; startDate: string; endDate: string; kind: LeaveKind; reason: string
  status: LeaveRequestStatus; documentId: string | null; documentName: string | null; submittedAt: string
  decisionNote: string | null; decidedBy: string | null; decidedAt: string | null
  /** Confirmed leave the admin entered directly, not from a request. */
  addedByAdmin?: boolean
}

export interface NewLeaveRange { startDate: string; endDate: string; kind: LeaveKind; reason: string; document?: PickedFile | null }

export const useMyLeaveRequests = () =>
  useQuery({ queryKey: ['leaveRequests', 'mine'], queryFn: () => get<LeaveRequestRange[]>('/api/leave-requests/mine') })

/** A request changes what My Leave shows (confirmed leave, caps) and the inbox, so refresh those too. */
function useRefreshAfter() {
  const qc = useQueryClient()
  return () => Promise.all(['leaveRequests', 'entries', 'leaveRules', 'notifications'].map(k => qc.invalidateQueries({ queryKey: [k] })))
}

export function useSendLeaveRequest() {
  const refresh = useRefreshAfter()
  return useMutation({
    mutationFn: async ({ document, ...range }: NewLeaveRange) =>
      post<LeaveRequestRange[]>('/api/leave-requests', { ranges: [{ ...range, documentId: document ? await uploadLeaveDocument(document) : null }] }),
    onSuccess: () => { hapticSuccess(); return refresh() },
    onError: hapticError,
  })
}

export function useCancelLeaveRange() {
  const refresh = useRefreshAfter()
  return useMutation({ mutationFn: (id: string) => del<void>(`/api/leave-requests/ranges/${id}`),
    onSuccess: () => { hapticSuccess(); return refresh() },
    onError: hapticError,
  })
}
