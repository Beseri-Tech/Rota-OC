// DTOs copied from web/src/api.ts (mirrors api/Rota.Api/Contracts.cs). Dates are "YYYY-MM-DD".

export type IsoDate = string
export type PeriodStatus = 'Open' | 'Locked' | 'Review' | 'Published'
export type AccountRole = 'Officer' | 'Admin' | 'Supervisor' | 'Master'

export interface Period {
  id: string; name: string; startDate: IsoDate; endDate: IsoDate; leaveDeadline: IsoDate | null
  status: PeriodStatus; isEditable: boolean; pointsBudget: number | null; swapDeadline: IsoDate | null
  opensAt?: string | null
  /** Which rota it belongs to (Primary when missing). */
  duty?: Duty
}
export interface RotaDay {
  date: IsoDate; isWeekendHoliday: boolean; holidayName: string | null
  personId: string | null; personName: string | null; isManual: boolean
  /** Second callers have up to three rows a day (on call, two day calls), specialists two; on call comes first. */
  slot?: ShiftSlot
  /** The assigned officer's phone, when they have one: for Call and WhatsApp. */
  personPhone?: string | null
}
export interface PublishedRota { period: Period; runId: string; days: RotaDay[]; inReview: boolean }
export interface Shift {
  date: IsoDate; isWeekendHoliday: boolean; holidayName: string | null; periodId: string; periodName: string
  inReview: boolean; runId: string; slot?: ShiftSlot
}
export interface AppNotification { id: number; kind: string; title: string; body: string | null; link: string | null; createdAt: string; read: boolean }
export interface Notifications { items: AppNotification[]; unread: number }
export interface FacilityRef { id: string; name: string; code: string; weekendDays: number[] | null }
export type Duty = 'Primary' | 'Second' | 'Specialist' | 'Dsa'
export type Department = 'Omfs' | 'Paeds'
/** A rota day's slot: the on-call, a second caller's day call (8am-5pm), or a specialist's department. */
export type ShiftSlot = 'OnCall' | 'DayCallOmfs' | 'DayCallPaeds' | 'SpecialistOmfs' | 'SpecialistPaeds'

export interface Me {
  accountId: string; email: string; role: AccountRole; personId: string | null; personName: string | null
  mustChangePassword: boolean; facility: FacilityRef | null
  /** The rota they are on (people on a rota only). */
  duty?: Duty | null
  /** The hospital's rotas the admin assigns by hand: no leave entry. */
  manualDuties?: Duty[]
  /** Their name card: position and grade come from the ETAP profile. */
  card?: { department: Department | null; clinicName: string | null; position: string | null; grade: string | null; phone: string | null } | null
}

/** Every rota's published shifts for a month (GET /api/timetable?month=YYYY-MM). */
/** Where someone works, for the name popup. */
export interface PersonPlace { clinicName: string | null; department: Department | null }
export interface TimetableCell { duty: Duty; slot: ShiftSlot; personId: string | null; name: string | null; phone: string | null; inReview?: boolean }
export interface TimetableDay { date: IsoDate; isWeekendHoliday: boolean; holidayName: string | null; cells: TimetableCell[] }
/** Yesterday, today and tomorrow of every rota (GET /api/oncall/now), for Home. */
export interface TimetableRange { duties: { duty: Duty; periods: string[] }[]; days: TimetableDay[] }
export interface TimetableMonth { year: number; month: number; duties: { duty: Duty; periods: string[] }[]; days: TimetableDay[] }

/** Auth contract (POST /api/auth/token and /token/refresh). */
export interface TokenResponse {
  accessToken: string; refreshToken: string; expiresIn: number; deviceId: string; mustChangePassword: boolean
}

/** My Leave (api/Rota.Api/Contracts.cs). `revision` is what the last GET returned; the PUT sends it back. */
export interface LeaveEntry { date: IsoDate; note: string | null; confirmed?: boolean }
export interface ConfirmedLeave { id: string; startDate: IsoDate; endDate: IsoDate; reason: string; reference: string | null }
export interface Entries {
  leave: LeaveEntry[]; preferred: IsoDate[]; confirmed?: ConfirmedLeave[]; excluded: boolean; revision?: string
}
export interface Holiday { date: IsoDate; name: string }
export interface LeaveRules {
  budget: number; extra: number; extraReason: string | null; weekdayAllowance: number
  busyDayCap: number; weekdayCap: number; onCall: number
  weekendCost: number; holidayCost: number; peakCost: number
  peaks: Holiday[]; othersOff: Record<IsoDate, number>
  confirmedDays: number; periodDays: number; pointsDeducted: number; weekdaysDeducted: number
  reward: number; rewardFrom: string | null; rewardDetail: string | null
  dayCaps?: Record<IsoDate, number>
}
export interface PersonProfile {
  id: string; blockedWeekdays: number[]; blockedReason: string | null
  clinicBlockedDays?: { clinicId: string; clinicName: string; date: IsoDate; reason: string | null }[]
}
