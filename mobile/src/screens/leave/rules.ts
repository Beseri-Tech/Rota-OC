// Pure leave logic for display only; mirrors web/src/leaveRules.ts and LeavePage.tsx. The server has the final say.
// No React or app imports so `node src/screens/leave/rules.check.ts` can run it.

import type { Entries, IsoDate, LeaveRules } from '../../api/types'

export type DayKind = 'weekday' | 'weekend' | 'holiday' | 'peak'
export type DayState = 'leave' | 'preferred' | null

const dayOfWeek = (iso: IsoDate) => new Date(`${iso}T00:00:00Z`).getUTCDay()

/** A public holiday on a weekend is a holiday; peak days only matter on weekdays. */
export const dayKind = (date: IsoDate, holidays: Set<IsoDate>, peaks: Set<IsoDate>, weekendDays: readonly number[]): DayKind =>
  holidays.has(date) ? 'holiday' : weekendDays.includes(dayOfWeek(date)) ? 'weekend' : peaks.has(date) ? 'peak' : 'weekday'

export const dayCost = (kind: DayKind, r: LeaveRules) =>
  kind === 'weekend' ? r.weekendCost : kind === 'holiday' ? r.holidayCost : kind === 'peak' ? r.peakCost : 0

/** The server works the limit out per day on the officers available; dayCaps has it when sent. */
export const dayCap = (kind: DayKind, r: LeaveRules, date: IsoDate) =>
  r.dayCaps?.[date] ?? (kind === 'weekday' ? r.weekdayCap : r.busyDayCap)

export function usage(dates: Iterable<IsoDate>, r: LeaveRules, kindOf: (d: IsoDate) => DayKind) {
  let points = 0
  let weekdays = 0
  for (const d of dates) {
    const kind = kindOf(d)
    points += dayCost(kind, r)
    if (kind === 'weekday') weekdays++
  }
  return { points, weekdays }
}

/** What the officer may spend: confirmed leave takes off its share. */
export const allowances = (r: LeaveRules) => ({
  points: r.budget + r.extra + r.reward - r.pointsDeducted,
  weekdays: r.weekdayAllowance - r.weekdaysDeducted,
})

/** Points and weekdays left after the given leave dates (negative = over). */
export function remaining(dates: Iterable<IsoDate>, r: LeaveRules, kindOf: (d: IsoDate) => DayKind) {
  const a = allowances(r)
  const u = usage(dates, r, kindOf)
  return { points: a.points - u.points, weekdays: a.weekdays - u.weekdays }
}

/** Places left on a day for leave: cap minus others off minus my own request. */
export const spotsLeft = (cap: number, othersOff: number, mine: boolean) => Math.max(0, cap - othersOff - (mine ? 1 : 0))

/** Full for leave: others already fill the cap and the day isn't already mine in the saved set (first come, first served). */
export const isFull = (cap: number, othersOff: number, savedMine: boolean) => !savedMine && othersOff >= cap

/** Why leave can't be added on this day (null = it can). `left` is points/weekdays left now, without this day. */
export function leaveBlockedReason(kind: DayKind, cost: number, full: boolean, left: { points: number; weekdays: number }): string | null {
  if (full) return 'Full: nobody else can take leave on this day.'
  if (cost > left.points) return `Not enough points (${cost} needed, ${Math.max(0, left.points)} left).`
  if (kind === 'weekday' && left.weekdays < 1) return 'No weekdays left.'
  return null
}

export const stateOf = (e: Pick<Entries, 'leave' | 'preferred'>, date: IsoDate): DayState =>
  e.leave.some(l => l.date === date) ? 'leave' : e.preferred.includes(date) ? 'preferred' : null

/** Dates whose state (leave / preferred / none) differs between two sets, sorted. */
export function differing(a: Pick<Entries, 'leave' | 'preferred'>, b: Pick<Entries, 'leave' | 'preferred'>): IsoDate[] {
  const all = new Set([...a.leave.map(l => l.date), ...a.preferred, ...b.leave.map(l => l.date), ...b.preferred])
  return [...all].filter(d => stateOf(a, d) !== stateOf(b, d)).sort()
}

/** Set one day to a state, keeping an existing leave note; leave and preferred exclude each other. */
export function setDay(e: Entries, date: IsoDate, state: DayState, note = 'Annual'): Entries {
  const old = e.leave.find(l => l.date === date)
  const leave = e.leave.filter(l => l.date !== date)
  if (state === 'leave') leave.push({ date, note: old?.note ?? note })
  const preferred = e.preferred.filter(d => d !== date)
  if (state === 'preferred') preferred.push(date)
  leave.sort((x, y) => x.date.localeCompare(y.date))
  return { ...e, leave, preferred: preferred.sort() }
}

/**
 * Apply one state to several days at once (select mode), in date order. Leave is added only where the rules allow it,
 * counting the points and weekdays used by the days before it; the others are returned as skipped.
 */
export function applyMany(e: Entries, dates: Iterable<IsoDate>, state: DayState, r: LeaveRules,
  kindOf: (d: IsoDate) => DayKind, fullOn: (d: IsoDate) => boolean): { value: Entries; skipped: IsoDate[] } {
  let value = e
  const skipped: IsoDate[] = []
  for (const d of [...dates].sort()) {
    if (state === 'leave' && stateOf(value, d) !== 'leave') {
      const kind = kindOf(d)
      const left = remaining(value.leave.map(l => l.date), r, kindOf)
      if (leaveBlockedReason(kind, dayCost(kind, r), fullOn(d), left)) { skipped.push(d); continue }
    }
    value = setDay(value, d, state)
  }
  return { value, skipped }
}
