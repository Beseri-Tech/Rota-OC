import { differenceInCalendarDays, format, parseISO } from 'date-fns'

import type { LeaveRequestRange, LeaveRequestStatus } from '../../api/leave-requests.ts'

export const dayCount = (start: string, end: string) => differenceInCalendarDays(parseISO(end), parseISO(start)) + 1

/** "Mon 5 – Fri 9 Jan · 5 days" (the year shows only when the range crosses years). */
export function rangeWords(start: string, end: string) {
  const a = parseISO(start), b = parseISO(end)
  const n = dayCount(start, end)
  const when = start === end ? format(a, 'EEE d MMM')
    : a.getFullYear() !== b.getFullYear() ? `${format(a, 'EEE d MMM yyyy')} – ${format(b, 'EEE d MMM yyyy')}`
      : a.getMonth() === b.getMonth() ? `${format(a, 'EEE d')} – ${format(b, 'EEE d MMM')}`
        : `${format(a, 'EEE d MMM')} – ${format(b, 'EEE d MMM')}`
  return `${when} · ${n} ${n === 1 ? 'day' : 'days'}`
}

const GROUPS: { title: string; statuses: LeaveRequestStatus[] }[] = [
  { title: 'Pending', statuses: ['Pending'] },
  { title: 'Approved', statuses: ['Approved'] },
  { title: 'Rejected', statuses: ['Rejected'] },
  { title: 'Withdrawn or removed', statuses: ['Cancelled', 'Removed'] },
]

/** Groups in a fixed order, empty ones dropped: pending soonest first, the rest latest first. */
export function groupRequests(list: LeaveRequestRange[]) {
  return GROUPS.map(g => ({
    title: g.title,
    rows: list.filter(r => g.statuses.includes(r.status))
      .sort((x, y) => (g.title === 'Pending' ? x.startDate.localeCompare(y.startDate) : y.startDate.localeCompare(x.startDate))),
  })).filter(g => g.rows.length > 0)
}
