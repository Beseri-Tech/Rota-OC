// DTOs copied from web/src/api.ts (mirrors api/Rota.Api/Contracts.cs). Dates are "YYYY-MM-DD".

export type IsoDate = string
export type PeriodStatus = 'Open' | 'Locked' | 'Review' | 'Published'
export type AccountRole = 'Officer' | 'Admin' | 'Supervisor' | 'Master'

export interface Period {
  id: string; name: string; startDate: IsoDate; endDate: IsoDate; leaveDeadline: IsoDate | null
  status: PeriodStatus; isEditable: boolean; pointsBudget: number | null; swapDeadline: IsoDate | null
  opensAt?: string | null
}
export interface RotaDay {
  date: IsoDate; isWeekendHoliday: boolean; holidayName: string | null
  personId: string | null; personName: string | null; isManual: boolean
  /** Only for yesterday, today and tomorrow: the officer to call now and next. */
  personPhone?: string | null
}
export interface PublishedRota { period: Period; runId: string; days: RotaDay[]; inReview: boolean }
export interface Shift {
  date: IsoDate; isWeekendHoliday: boolean; holidayName: string | null; periodId: string; periodName: string
  inReview: boolean; runId: string
}
export interface AppNotification { id: number; kind: string; title: string; body: string | null; link: string | null; createdAt: string; read: boolean }
export interface Notifications { items: AppNotification[]; unread: number }
export interface FacilityRef { id: string; name: string; code: string; weekendDays: number[] | null }
export interface Me {
  accountId: string; email: string; role: AccountRole; personId: string | null; personName: string | null
  mustChangePassword: boolean; facility: FacilityRef | null
}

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
