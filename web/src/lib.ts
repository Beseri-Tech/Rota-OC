import { useMediaQuery } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import type { AccountRole, Duty, Department, Period, ShiftSlot } from './api'

export function notifyError(e: unknown, title = 'Something went wrong') {
  notifications.show({ color: 'red', title, message: e instanceof Error ? e.message : String(e) })
}

export function notifyOk(message: string, title = 'Saved') {
  notifications.show({ color: 'green', title, message })
}

export function notifyWarning(message: string, title: string) {
  notifications.show({ color: 'yellow', title, message, autoClose: false })
}

/** Pick a sensible default period: a preferred one, else the latest open/locked, else the latest. */
export function defaultPeriod(periods: Period[] | undefined, prefer: (p: Period) => boolean = p => p.isEditable): Period | undefined {
  const sorted = [...(periods ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate))
  return sorted.find(prefer) ?? sorted.find(p => p.status !== 'Published') ?? sorted[0]
}

/** Keep an explicit choice if it still exists, otherwise fall back to the default. */
export function pick<T extends { id: string }>(items: T[] | undefined, chosen: string | null, fallback: T | undefined): T | undefined {
  return items?.find(i => i.id === chosen) ?? fallback
}

/** True on phones: narrower than Mantine's sm breakpoint (48em, 768px). Read on first render so layouts don't flash. */
export function usePhone() {
  return useMediaQuery('(max-width: 47.99em)', false, { getInitialValueInEffect: false })
}

export const DUTY_LABEL: Record<Duty, string> = {
  Primary: 'First caller', Second: 'Second caller', Specialist: 'Specialist', Dsa: 'DSA',
}
export const DEPARTMENT_LABEL: Record<Department, string> = { Omfs: 'OMFS', Paeds: 'PAEDS' }
/** What someone can manage. 'Officer' is the API's name for staff. */
export const ACCESS_LABEL: Record<AccountRole, string> = { Officer: 'Staff', Admin: 'Admin', Supervisor: 'Supervisor', Master: 'Master' }
/** What someone does on call, e.g. "Second caller OMFS". */
export const positionText = (p: { onRota?: boolean; duty: Duty; department?: Department | null }) =>
  p.onRota === false ? 'Not on call' : DUTY_LABEL[p.duty] + (p.department ? ` ${DEPARTMENT_LABEL[p.department]}` : '')
/** Empty for the on-call, which is the only slot most rotas have. */
export const SLOT_LABEL: Record<ShiftSlot, string> = {
  OnCall: '', DayCallOmfs: 'Day call OMFS', DayCallPaeds: 'Day call PAEDS', SpecialistOmfs: 'Specialist OMFS', SpecialistPaeds: 'Specialist PAEDS',
}
/** The department alone, for lines under a day. */
export const SLOT_SHORT: Record<ShiftSlot, string> = { OnCall: '', DayCallOmfs: 'OMFS', DayCallPaeds: 'PAEDS', SpecialistOmfs: 'OMFS', SpecialistPaeds: 'PAEDS' }
export const isDayCall = (s: ShiftSlot) => s === 'DayCallOmfs' || s === 'DayCallPaeds'

/** A period's name, with its rota unless it is the first caller's. */
export const periodLabel = (p: Period) => (p.duty && p.duty !== 'Primary' ? `${DUTY_LABEL[p.duty]}: ${p.name}` : p.name)
