import { addDays, addMonths, format, parseISO } from 'date-fns'

import type { CaseInput, OnCallCase } from '../../api/cases.ts'

const iso = (d: Date) => format(d, 'yyyy-MM-dd')
export const addIsoDays = (date: string, n: number) => iso(addDays(parseISO(date), n))

/** Before 08:00 you are still on the previous day's shift (the web's currentShift). */
export const currentShift = (now: Date): string => (now.getHours() < 8 ? addIsoDays(iso(now), -1) : iso(now))

export const hm = (t: string) => t.slice(0, 5)
export const duration = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`

/** Minutes from start to finish ("HH:mm"); a finish at or before the start is the next day. Null until both are filled in. */
export function minutesBetween(start: string, finish: string): number | null {
  if (!/^\d\d:\d\d/.test(start) || !/^\d\d:\d\d/.test(finish)) return null
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  const m = (toMin(finish) - toMin(start) + 1440) % 1440
  return m === 0 ? 1440 : m
}

/** U/L every new case starts with; the officer edits it. */
export const DEFAULT_UNDERLYING = 'NKMI, NKDFA'

export const blank = (onCallDate: string): CaseInput => ({
  date: onCallDate, timeStart: '', timeFinish: '', onCallDate, patientName: '', patientIdNo: '', underlyingCondition: DEFAULT_UNDERLYING, gender: '', age: null, race: null,
  referralSource: null, department: null, diagnosis: null, management: null, plan: null, officerId: null, taggers: null,
  dsaName: null, dsaStatus: null, confidential: false, spokenTo: null, seenBy: null, caseType: null, presentation: null,
  investigations: null, prescription: null, edZone: null,
})

/** After saving a new case: a fresh form that keeps only the shift, taggers and DSA (the web's `carry`). */
export const carryOver = (v: CaseInput, shift: string): CaseInput =>
  ({ ...blank(shift), taggers: v.taggers, dsaName: v.dsaName, dsaStatus: v.dsaStatus })

export const toInput = (c: OnCallCase): CaseInput => ({
  date: c.date, timeStart: hm(c.timeStart), timeFinish: hm(c.timeFinish), onCallDate: c.onCallDate, patientName: c.patientName,
  patientIdNo: c.patientIdNo, underlyingCondition: c.underlyingCondition, gender: c.gender, age: c.age, race: c.race, referralSource: c.referralSource, department: c.department,
  diagnosis: c.diagnosis, management: c.management, plan: c.plan, officerId: c.personId, taggers: c.taggers, dsaName: c.dsaName,
  dsaStatus: c.dsaStatus, confidential: c.confidential, spokenTo: c.spokenTo, seenBy: c.seenBy, caseType: c.caseType,
  presentation: c.presentation, investigations: c.investigations, prescription: c.prescription, edZone: c.edZone,
})

/** A case starting before 08:00 is usually after midnight: the day after the shift date. */
export const seenDateFor = (shift: string, start: string) => (start && start < '08:00' ? addIsoDays(shift, 1) : shift)

/** The web's `ready`: every required field is filled in. */
export type CaseSection = 'shift' | 'dsa' | 'patient' | 'clinical'

/** Every required field with whether it's filled, in form order: drives the progress header and each section's tick. */
export function requiredFields(v: CaseInput): { section: CaseSection; label: string; ok: boolean }[] {
  return [
    { section: 'shift', label: 'Times', ok: !!(v.date && minutesBetween(v.timeStart, v.timeFinish)) },
    { section: 'dsa', label: 'DSA name', ok: !!v.dsaName?.trim() },
    { section: 'dsa', label: 'DSA status', ok: !!v.dsaStatus },
    { section: 'patient', label: 'Department', ok: !!v.department },
    { section: 'patient', label: 'Patient name', ok: !!v.patientName.trim() },
    { section: 'patient', label: 'ID number', ok: !!v.patientIdNo.trim() },
    { section: 'patient', label: 'Gender', ok: !!v.gender },
    ...(v.referralSource === 'ED' ? [{ section: 'patient' as const, label: 'ED zone', ok: !!v.edZone }] : []),
    { section: 'clinical', label: 'Case type', ok: !!v.caseType },
  ]
}

export const caseReady = (v: CaseInput) => requiredFields(v).every(f => f.ok)

/** The request body: times get seconds, the shift is the on-call date. */
export const toBody = (v: CaseInput): CaseInput =>
  ({ ...v, onCallDate: v.onCallDate ?? v.date, timeStart: `${v.timeStart}:00`, timeFinish: `${v.timeFinish}:00` })

/** Cases grouped by on-call date, newest date first; inside a day the latest start first. */
export function groupByShift(cases: OnCallCase[]) {
  const by = new Map<string, OnCallCase[]>()
  for (const c of cases) by.set(c.onCallDate, [...(by.get(c.onCallDate) ?? []), c])
  return [...by.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, rows]) => ({ date, rows: rows.sort((a, b) => (b.date + b.timeStart).localeCompare(a.date + a.timeStart)) }))
}

export const shiftMonth = (ym: string, n: number) => format(addMonths(parseISO(`${ym}-01`), n), 'yyyy-MM')
