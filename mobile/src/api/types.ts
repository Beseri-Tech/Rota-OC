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
