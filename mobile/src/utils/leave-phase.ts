import type { Period } from '../api/types'

export type LeavePhase = 'soon' | 'open' | 'closed'

/** Opening soon (not open yet), open (before the deadline) or closed (deadline passed or locked, until the rota is in review). */
export function leavePhase(p: Pick<Period, 'status' | 'opensAt' | 'leaveDeadline'>, now: Date, today: string): LeavePhase {
  if (p.status === 'Locked' || (p.leaveDeadline && p.leaveDeadline < today)) return 'closed'
  return p.opensAt && new Date(p.opensAt) > now ? 'soon' : 'open'
}
