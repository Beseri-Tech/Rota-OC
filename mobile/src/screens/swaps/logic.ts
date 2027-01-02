import { format, parseISO } from 'date-fns'

import type { Swap } from '../../api/swaps.ts'
import type { PublishedRota } from '../../api/types.ts'

export const dayText = (iso: string) => format(parseISO(iso), 'EEE d MMM')

/** Pending swaps I must answer, pending ones I sent, and everything decided (newest first, as the API sends them). */
export function groupSwaps(swaps: Swap[], me: string | null | undefined) {
  const pending = swaps.filter(s => s.status === 'Pending')
  return {
    waiting: pending.filter(s => s.toPersonId === me),
    sent: pending.filter(s => s.fromPersonId === me),
    earlier: swaps.filter(s => s.status !== 'Pending'),
  }
}

/** Plain words. The requester takes the other's date (toDate) and gives their own (fromDate). */
export function swapText(s: Swap, me: string | null | undefined) {
  if (s.toPersonId === me) return `${s.fromName} asks for your ${dayText(s.toDate)}; they'd give you ${dayText(s.fromDate)}`
  if (s.fromPersonId === me) return `You asked ${s.toName} for their ${dayText(s.toDate)}; you'd give them ${dayText(s.fromDate)}`
  return `${s.fromName} (${dayText(s.fromDate)}) and ${s.toName} (${dayText(s.toDate)})`
}

/** The web's rule (swapsOpen): rota in review, the day not past, and before the swap deadline. The server still has the last word. */
export function canAskForSwap(rota: PublishedRota | undefined, date: string, today: string) {
  const deadline = rota?.period.swapDeadline
  return !!rota?.inReview && date >= today && (!deadline || today <= deadline)
}

/** Other officers' coming on-call days in this rota: what the requester can ask for (day call isn't swapped). */
export function swapChoices(rota: PublishedRota, me: string, today: string) {
  return rota.days.filter(d => (d.slot ?? 'OnCall') === 'OnCall' && d.personId && d.personId !== me && d.date >= today)
}
