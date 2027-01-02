// Typed client for Rota.Api. Types mirror api/Rota.Api/Contracts.cs; dates are "YYYY-MM-DD".

export type IsoDate = string

export type PeriodStatus = 'Open' | 'Locked' | 'Review' | 'Published'
export type SwapStatus = 'Pending' | 'Accepted' | 'Declined' | 'Cancelled' | 'Expired'
export type OfficerStatus = 'OnCall' | 'Excluded' | 'Left'
export type AccountRole = 'Officer' | 'Admin' | 'Supervisor' | 'Master'
/** Which rota: first caller (Primary), second caller, specialist or DSA. Each has its own periods. */
export type Duty = 'Primary' | 'Second' | 'Specialist' | 'Dsa'
export const DUTIES: Duty[] = ['Primary', 'Second', 'Specialist', 'Dsa']
export type Department = 'Omfs' | 'Paeds'
/** OnCall: the duty's 5pm-8am on-call. Second callers also have day call (8am-5pm, working days) per department. */
export type ShiftSlot = 'OnCall' | 'DayCallOmfs' | 'DayCallPaeds' | 'SpecialistOmfs' | 'SpecialistPaeds'

export interface Totals { total: number; weekday: number; weekendHoliday: number }
export interface Period {
  id: string; name: string; startDate: IsoDate; endDate: IsoDate; leaveDeadline: IsoDate | null
  status: PeriodStatus; isEditable: boolean; pointsBudget: number | null; swapDeadline: IsoDate | null
  /** Officers left out of this period's rota (admin list only). */
  excludedPersonIds?: string[]
  /** When leave opens to officers (ISO instant); null means it is already open. */
  opensAt?: string | null
  duty: Duty
}
export interface Holiday { date: IsoDate; name: string }
/** A public holiday or peak day applied to one rota period. */
export type PeriodDayKind = 'Holiday' | 'Peak'
export interface PeriodDay { date: IsoDate; kind: PeriodDayKind; name: string }
/** confirmed: confirmed leave entered by an admin (approved absence); officers can't change it. */
export interface LeaveEntry { date: IsoDate; note: string | null; confirmed?: boolean }
export interface ConfirmedLeave { id: string; startDate: IsoDate; endDate: IsoDate; reason: string; reference: string | null }
export interface RotaDay {
  date: IsoDate; isWeekendHoliday: boolean; holidayName: string | null
  personId: string | null; personName: string | null; isManual: boolean
  /** Several rows share a date in a second-caller rota (day call OMFS / PAEDS and the on-call). */
  slot: ShiftSlot
}

export interface PersonSummary { id: string; code: string; name: string; duty: Duty }
export interface PersonProfile {
  id: string; code: string; name: string; totals: Totals; totalsKnown: boolean
  /** Weekdays (0 = Sunday ... 6 = Saturday) the officer can never be on call, with the admin's reason. */
  blockedWeekdays: number[]; blockedReason: string | null
  /** Dates the admin blocked for the officer's whole clinic. */
  clinicBlockedDays?: ClinicBlockedDay[]
}
/** inReview: from a rota still in review (can change before it's published). */
export interface Shift {
  date: IsoDate; isWeekendHoliday: boolean; holidayName: string | null; periodId: string; periodName: string
  inReview: boolean; runId: string; slot: ShiftSlot
}
export interface Swap {
  id: string; runId: string; periodName: string; fromPersonId: string; fromName: string; fromDate: IsoDate
  toPersonId: string; toName: string; toDate: IsoDate; note: string | null; status: SwapStatus; createdAt: string
  warnings: string[]
}
export interface AppNotification { id: number; kind: string; title: string; body: string | null; link: string | null; createdAt: string; read: boolean }
export interface Notifications { items: AppNotification[]; unread: number }
/** leave: the officer's own leave. confirmed: read only, ignored when saving. */
export interface Entries { leave: LeaveEntry[]; preferred: IsoDate[]; confirmed?: ConfirmedLeave[]; excluded?: boolean; revision?: string | null
  /** Only on a save by an admin: the leave limits the save went past. */
  warnings?: string[] | null }
export interface ParseResponse { dates: IsoDate[]; error: string | null }
export interface OverviewDay { date: IsoDate; isWeekendHoliday: boolean; holidayName: string | null; available: number }
export interface OverviewPerson { id: string; code: string; name: string; leave: LeaveEntry[]; preferred: IsoDate[] }
export interface Overview { period: Period; days: OverviewDay[]; people: OverviewPerson[] }
export interface PublishedRota { period: Period; runId: string; days: RotaDay[]; inReview: boolean }

export type DocumentKind = 'Manual' | 'LeaveDocument' | 'Other' | 'RotaReport' | 'SuratArahan'
export interface ArchivedReport {
  documentId: string; runId: string; periodName: string; fileName: string; sizeBytes: number
  createdAt: string; createdBy: string | null; runIsPublished: boolean
  facilityCode: string | null
}
export interface UnarchivedRun { runId: string; periodName: string; publishedAt: string | null; facilityCode: string | null }
export interface ReportArchive { storageEnabled: boolean; reports: ArchivedReport[]; unarchived: UnarchivedRun[] }
export interface StoredDocument {
  id: string; kind: DocumentKind; fileName: string; contentType: string; sizeBytes: number
  uploadedAt: string | null; parentType: string | null; parentId: string | null
}
export interface UploadTicket { documentId: string; uploadUrl: string; method: string; expiresInSeconds: number; requiredHeaders: Record<string, string> }

export interface ShiftCandidate { personId: string; name: string; shifts: number }
export interface ApprovalConflict {
  runId: string; periodId: string; periodName: string; date: IsoDate; isPublished: boolean; candidates: ShiftCandidate[]
}
export interface LeaveApproval {
  id: string; personId: string; personCode: string; personName: string; startDate: IsoDate; endDate: IsoDate
  reason: string; reference: string | null; createdBy: string | null; createdAt: string; conflicts: ApprovalConflict[]; kind: LeaveKind
  /** The document the officer attached to the request this leave came from, if any. */
  documentId: string | null; documentName: string | null
}
export type LeaveKind = 'Trip' | 'Cr' | 'Relief' | 'Other'
export const LEAVE_KINDS: { value: LeaveKind; label: string }[] = [
  { value: 'Trip', label: 'Trip' },
  { value: 'Cr', label: 'CR (cuti rehat)' },
  { value: 'Relief', label: 'Relief duty' },
  { value: 'Other', label: 'Other' },
]
export const kindLabel = (k: LeaveKind) => LEAVE_KINDS.find(x => x.value === k)?.label ?? k
export interface UpsertLeaveApproval { personId: string; startDate: IsoDate; endDate: IsoDate; reason: string; reference: string | null; kind?: LeaveKind }
export interface LeaveApprovalBatchRequest { personId: string; ranges: { startDate: IsoDate; endDate: IsoDate }[]; reason: string; reference: string | null; kind?: LeaveKind }
export type LeaveRequestStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled' | 'Removed'
export interface LeaveRequestRange {
  id: string; requestId: string; personId: string; personCode: string; personName: string
  startDate: IsoDate; endDate: IsoDate; kind: LeaveKind; reason: string; status: LeaveRequestStatus
  documentId: string | null; documentName: string | null; documentSize: number | null; submittedAt: string
  decisionNote: string | null; decidedBy: string | null; decidedAt: string | null; overlaps: string[]
  /** Confirmed leave the admin entered directly, not from a request. */
  addedByAdmin?: boolean
}
export interface NewLeaveRequestRange { startDate: IsoDate; endDate: IsoDate; kind: LeaveKind; reason: string; file: File | null }
export interface DecideLeaveRequestResult { range: LeaveRequestRange; warnings: string[] }
export interface LeaveApprovalBatchResult { approvals: LeaveApproval[]; warnings: string[] }
export interface LeaveApprovalResult { approval: LeaveApproval; warnings: string[] }

export interface AdminPerson {
  id: string; code: string; name: string; status: OfficerStatus; statusReason: string | null; excludedUntil: IsoDate | null
  clinicId: string | null; clinicName: string | null; districtId: string | null; district: string | null
  stateId: string | null; state: string | null; phone: string | null
  sortOrder: number; extraShift: boolean; preferWeekendHoliday: boolean; weekendWeight: number
  /**
   * Sign-in: email is null only for officers from before sign-in and officers were one record ("email needed").
   * invited: has a password (temporary or their own); invitePending: hasn't signed in and set their own yet.
   * enabled: the admin's switch; accountEnabled: can actually sign in (email, invited and enabled).
   */
  email: string | null; role: AccountRole; invitePending: boolean; accountEnabled: boolean; enabled: boolean; invited: boolean
  lastLoginAt: string | null
  blockedWeekdays: number[]; blockedReason: string | null
  duty: Duty; department: Department | null
  /** Admins and supervisors: the extra duties they run (null for others). */
  managesDuties: Duty[] | null
}
/** One person: officer details and their sign-in. Email is required; someone not yet invited is invited by the save. */
export interface UpsertPerson {
  name: string; code: string | null; status: OfficerStatus; extraShift: boolean; preferWeekendHoliday: boolean
  weekendWeight: number; statusReason: string | null; excludedUntil: IsoDate | null; clinicId: string | null; phone: string | null
  /** Empty only for someone on a rota other than the first caller's who doesn't sign in (e.g. DSAs during the trial). */
  email: string; role: AccountRole; enabled: boolean
  blockedWeekdays: number[]; blockedReason: string | null
  duty: Duty; department: Department | null; managesDuties: Duty[]
}
/** invite is set when the save invited them (tempPassword when email is off or not set up). */
export interface SavePersonResult { id: string; invite: InviteResult | null }
export interface TransferTarget { id: string; name: string; code: string; district: string; state: string }
export interface Me {
  accountId: string; email: string; role: AccountRole; personId: string | null; personName: string | null
  mustChangePassword: boolean
  /** The hospital they work in; for a master the one they picked (null = none). */
  facility: FacilityRef | null
  /** The rota they are on (people on a rota only). */
  duty: Duty | null
  /** The rotas they see and, for admins, run; null = all. */
  duties: Duty[] | null
  /** The hospital's rotas the admin assigns by hand: no leave entry, no generator. */
  manualDuties?: Duty[]
  /** Their name card: position and grade come from the ETAP profile. */
  card: { department: Department | null; clinicName: string | null; position: string | null; grade: string | null; phone: string | null } | null
}
/** weekendDays: the state's weekly rest days (0 = Sunday ... 6 = Saturday). */
export interface FacilityRef { id: string; name: string; code: string; weekendDays: number[] | null }
/** A hospital that runs its own rota (state -> district -> hospital). */
export interface Facility {
  id: string; name: string; code: string; districtId: string; district: string; stateId: string; state: string
  officers: number; accounts: number; currentPeriod: string | null; currentPeriodStatus: PeriodStatus | null
}
export interface UpsertFacility { name: string; code: string; districtId: string }
export interface Account {
  id: string; email: string; role: AccountRole; personId: string | null; personName: string | null; enabled: boolean
  mustChangePassword: boolean; tempPasswordExpiresAt: string | null; lastLoginAt: string | null
  /** The hospital it belongs to; null for masters. */
  facilityId: string | null; facilityCode: string | null
}
/** One patient seen on call. Times are "HH:mm:ss"; a finish at or before the start is the next day. */
export interface CaseInput {
  date: IsoDate; timeStart: string; timeFinish: string; onCallDate: IsoDate | null
  patientName: string; patientIdNo: string
  /** U/L: underlying medical condition (new cases start with NKMI, NKDFA). */
  underlyingCondition: string | null; gender: string; age: string | null; race: string | null
  referralSource: string | null; department: string | null; diagnosis: string | null; management: string | null; plan: string | null
  /** The on-call officer in charge; null = whoever the rota has on call that date. */
  officerId: string | null; taggers: string | null; dsaName: string | null; dsaStatus: string | null; confidential: boolean
  /** S/T and S/B, as typed. */
  spokenTo: string | null; seenBy: string | null
  /** TRAUMA (P/W, "presented with") or NON-TRAUMA (C/O, "complaint of"); presentation is that text. */
  caseType: 'TRAUMA' | 'NON-TRAUMA' | null; presentation: string | null
  /** Ix done, comma-separated; Rx given. */
  investigations: string | null; prescription: string | null
  /** For an ED referral: the zone. */
  edZone: 'GREEN' | 'YELLOW' | 'RED' | null
}
export interface OnCallCase extends Omit<CaseInput, 'onCallDate' | 'officerId'> {
  id: string; personId: string; officer: string; recordedBy: string; onCallDate: IsoDate; minutes: number; canEdit: boolean
  /** Recorded by, or the officer in charge is, the signed-in user: they can make its WhatsApp passover. */
  canShare: boolean
  updatedAt: string
}
export interface CaseImportRow { line: number; date: IsoDate | null; officer: string | null; duplicate: boolean; errors: ImportError[] }
export interface CaseImportResult { rows: CaseImportRow[]; fileErrors: string[]; committed: boolean; added: number; duplicates: number }
/** One on-call day of an ETAP claim as typed: times are "HH:mm:ss". */
export interface EtapRowInput { date: IsoDate; fromDate: IsoDate; fromTime: string; toDate: IsoDate; toTime: string }
export type EtapDayType = 'Working' | 'Rest' | 'Holiday'
export interface EtapRow extends EtapRowInput {
  minutes: number; dayType: EtapDayType; holidayName: string | null; caseMinutes: number; caseCount: number
  /** 2a / 2b: passive call 4 h or more (working day / rest day or holiday); 3a / 3b: under 4 h. */
  category: string; inRota: boolean; rotaOfficer: { personId: string; name: string } | null
}
export interface EtapLine { category: string; label: string; days: number; rate: number; amount: number }
export interface EtapPatient { date: IsoDate; name: string | null; regNo: string | null; minutes: number; diagnosisAndTreatment: string | null; notes: string | null; confidential: boolean }
export interface SuratArahan { id: string; documentId: string; fileName: string; effectiveFrom: IsoDate; reference: string | null; createdAt: string }
export interface EtapClaim {
  month: string; profileVerified: boolean; specialist: boolean; rows: EtapRow[]; rotaDates: IsoDate[]; lines: EtapLine[]
  totalDays: number; totalAmount: number; patients: EtapPatient[]; suratArahan: SuratArahan | null; saved: boolean
  unclaimedRotaRows: EtapRowInput[]
  /** Weekend or public holiday dates this month (for the usual 08:00 to 08:00 times). */
  restDates: IsoDate[]
}
/** The officer's own ETAP details (section A). Only they can see it. */
export interface ProfileInput {
  fullName: string | null; icNo: string | null; jawatan: string | null; gred: string | null; tarikhPewartaanPakar: IsoDate | null
  unitTempatBertugas: string | null; alamatRumah: string | null; jarakKm: number | null; noGaji: string | null
  noTelefonPejabat: string | null; noTelefonBimbit: string | null; noAkaunBank: string | null; namaCawanganBank: string | null
}
/** verified: verified and unchanged since; missing: required fields still empty. */
export interface EtapProfile extends ProfileInput { email: string | null; verified: boolean; verifiedAt: string | null; missing: string[] }
/** configured: SMTP is set up on the server; enabled: the masters' on/off switch. */
export interface EmailSettings { configured: boolean; enabled: boolean }
/** tempPassword only comes back when the email could not be sent. */
export interface InviteResult { accountId: string; emailSent: boolean; tempPassword: string | null }
export interface TallyRow {
  personId: string; code: string; name: string; status: OfficerStatus; clinicName: string | null; district: string | null
  weekday: number; weekendHoliday: number; total: number; publishedWeekday: number; publishedWeekendHoliday: number
  known: boolean; duty: Duty
  /** Second callers' day-call week blocks: the admin's adjustment + published rotas (not in total). */
  dayCallWeeks: number; publishedDayCallWeeks: number
}
// State -> district -> clinic -> officer.
export interface District { id: string; name: string; clinics: number }
/** weekendDays: weekly rest days (0 = Sunday ... 6 = Saturday), for the ETAP day type. */
export interface State { id: string; name: string; districts: District[]; weekendDays: number[] }
export interface Clinic { id: string; name: string; districtId: string; district: string; state: string; people: number }
/** A date nobody from the clinic can be on call (e.g. a clinic event). */
export interface ClinicBlockedDay { clinicId: string; clinicName: string; date: IsoDate; reason: string | null }
export interface UpsertClinic { name: string; districtId: string }
export interface ImportRow {
  line: number; name: string; code: string | null; email: string | null; role: AccountRole | null; phone: string | null
  state: string | null; district: string | null; clinic: string | null; errors: ImportError[]
  duty: Duty; department: Department | null
}
/** One problem in one cell: column is the header as written in the file, letter the spreadsheet column (A, B, ...). */
export interface ImportError { column: string; letter: string; message: string }
export interface IssuedPassword { name: string; email: string; tempPassword: string }
/** committed: false = only checked (or something was wrong); nothing is saved unless every row is valid. */
export interface ImportResult {
  rows: ImportRow[]; fileErrors: string[]; committed: boolean; added: number; invited: number; passwords: IssuedPassword[]
}
export interface UpsertPeriod {
  name: string; startDate: IsoDate; endDate: IsoDate; leaveDeadline: IsoDate | null; pointsBudget: number | null
  excludedPersonIds?: string[]
  /** ISO instant to open leave at; null = open now. */
  opensAt?: string | null
  /** Whose rota; only used when creating. */
  duty?: Duty
}
/** Leave limits for one officer in one period; budget excludes the admin's extra points. */
export interface LeaveRules {
  budget: number; extra: number; extraReason: string | null; weekdayAllowance: number
  busyDayCap: number; weekdayCap: number; onCall: number
  weekendCost: number; holidayCost: number; peakCost: number
  peaks: Holiday[]; othersOff: Record<IsoDate, number>
  /** Daily limit per date: a share of the officers available that day (on call minus confirmed leave). othersOff excludes confirmed leave. */
  dayCaps?: Record<IsoDate, number>
  /** Confirmed leave takes away the share of points and weekdays equal to the share of the period it covers. */
  confirmedDays: number; periodDays: number; pointsDeducted: number; weekdaysDeducted: number
  /** Bonus points for busy-day shifts in the previous rota: reward is the points, rewardFrom that rota's name, rewardDetail what earned it. */
  reward: number; rewardFrom: string | null; rewardDetail: string | null
}
export interface PointsRow {
  personId: string; code: string; name: string; pointsUsed: number; budget: number; extra: number; reason: string | null
  weekdaysUsed: number; weekdayAllowance: number
  confirmedDays: number; pointsDeducted: number; weekdaysDeducted: number
  reward: number; rewardFrom: string | null; rewardDetail: string | null
}

export interface Run {
  id: string; periodId: string; createdAt: string; seed: number; isPublished: boolean; isInReview: boolean
  warnings: string[]; unassigned: number; consecutivePairs: number; manualChanges: number
}
export interface RunStat {
  personId: string; code: string; name: string; total: number; weekday: number; weekendHoliday: number
  leaveDays: number; priorWeekendHoliday: number | null; dayCallWeeks: number
}

/** Every duty's published rota for one month, side by side. */
export interface TimetableRange { duties: { duty: Duty; periods: string[] }[]; days: TimetableDay[] }
export interface TimetableMonth { year: number; month: number; duties: { duty: Duty; periods: string[] }[]; days: TimetableDay[] }
export interface TimetableDay { date: IsoDate; isWeekendHoliday: boolean; holidayName: string | null; cells: TimetableCell[] }
export interface TimetableCell { duty: Duty; slot: ShiftSlot; personId: string | null; name: string | null; phone: string | null; inReview?: boolean }
export interface RunOther { personId: string; name: string }
export interface RunDetail { run: Run; days: RotaDay[]; stats: RunStat[]; others?: RunOther[] }
export interface PublishedChangeResponse { applied: boolean; warnings: string[] }
export interface OverrideResponse { day: RotaDay; warnings: string[] }

/** One audit-log entry. detail, before and after are whatever the change was logged with (before is null for something
 * new, after for something deleted). */
export interface AuditEntry {
  id: number; at: string; accountId: string | null; actorEmail: string | null; actorName: string | null; action: string
  entity: string | null; entityId: string | null; personId: string | null; personName: string | null
  detail: unknown; before: unknown; after: unknown; ip: string | null; userAgent: string | null
  /** The hospital it happened in; null for app-wide changes (hospitals, locations, masters, settings). */
  facilityCode: string | null
}
export interface AuditPage { items: AuditEntry[]; total: number; page: number; pageSize: number }
export interface AuditFilters { actors: { accountId: string; email: string; name: string | null }[]; actions: string[]; entities: string[] }
export interface AuditQuery {
  /** A hospital's id, or "none" for app-wide changes. */
  facility?: string
  from?: IsoDate; to?: IsoDate; accountId?: string; action?: string; entity?: string; personId?: string; page?: number
  pageSize?: number
}

export type FeedbackCategory = 'Bug' | 'Suggestion' | 'Other'
/** page: the app path the sender was on. resolvedAt is null while it's open. */
export interface Feedback {
  id: number; createdAt: string; category: FeedbackCategory; message: string; page: string | null; accountId: string | null
  senderEmail: string | null; senderName: string | null; resolvedAt: string | null; resolvedByEmail: string | null
}
/** open: every unresolved item, whatever the filters. */
export interface FeedbackPage { items: Feedback[]; total: number; page: number; pageSize: number; open: number }
export interface FeedbackQuery { status?: 'open' | 'resolved'; category?: FeedbackCategory; page?: number; pageSize?: number }

/** Error carrying the API's problem-details message. */
export class ApiError extends Error {
  readonly status: number
  /** The problem-details body: machine-readable `code` ('stale', 'day-full'), `entries`, `dates`. */
  readonly problem?: { code?: string; entries?: Entries; dates?: IsoDate[] }
  constructor(status: number, message: string, problem?: ApiError['problem']) {
    super(message)
    this.status = status
    this.problem = problem
  }
}

/** Where the API lives: empty when it serves this app itself (and in dev, via the Vite proxy); set VITE_API_URL at build
 * time when the app is hosted separately, e.g. on Cloudflare Pages. */
const API = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData
  const res = await fetch(API + url, {
    method,
    credentials: 'include',
    headers: body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  })

  if (!res.ok) throw new ApiError(res.status, await problemMessage(res.clone()), await res.json().catch(() => undefined))
  if (res.status === 204 || res.status === 201 && res.headers.get('content-length') === '0') return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

async function problemMessage(res: Response): Promise<string> {
  try {
    const p = await res.json()
    if (p.errors) return Object.values(p.errors as Record<string, string[]>).flat().join(' ')
    return p.detail ?? p.title ?? res.statusText
  } catch {
    return res.status === 401 ? 'Please log in again.' : res.statusText || `Request failed (${res.status})`
  }
}

const get = <T,>(url: string) => request<T>('GET', url)
const post = <T,>(url: string, body?: unknown) => request<T>('POST', url, body ?? {})
const put = <T,>(url: string, body: unknown) => request<T>('PUT', url, body)
const del = <T,>(url: string) => request<T>('DELETE', url)

const q = (params: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined)).toString()
  return s ? `?${s}` : ''
}

export const api = {
  people: () => get<PersonSummary[]>('/api/people'),
  /** Second callers and specialists, for a case's Spoken to / Seen by. */
  seniors: () => get<PersonSummary[]>('/api/people/seniors'),
  person: (id: string) => get<PersonProfile>(`/api/people/${id}`),
  shifts: (personId: string) => get<Shift[]>(`/api/people/${personId}/shifts`),
  periods: (status?: PeriodStatus) => get<Period[]>(`/api/periods${q({ status })}`),
  holidays: (from?: IsoDate, to?: IsoDate) => get<Holiday[]>(`/api/holidays${q({ from, to })}`),
  myLeaveRequests: () => get<LeaveRequestRange[]>('/api/leave-requests/mine'),
  cancelLeaveRequest: (rangeId: string) => del<void>(`/api/leave-requests/ranges/${rangeId}`),
  /** Uploads each range's document straight to R2 first, then sends the ranges with the finished documents' ids. */
  sendLeaveRequest: async (ranges: NewLeaveRequestRange[]) => {
    const body = []
    for (const { file, ...r } of ranges) {
      const documentId = file ? (await uploadDocument(file, 'LeaveDocument')).id : null
      body.push({ ...r, documentId })
    }
    return post<LeaveRequestRange[]>('/api/leave-requests', { ranges: body })
  },
  entries: (personId: string, periodId: string) => get<Entries>(`/api/people/${personId}/entries${q({ periodId })}`),
  saveEntries: (personId: string, periodId: string, body: Entries) =>
    put<Entries>(`/api/people/${personId}/entries${q({ periodId })}`, body),
  parse: (text: string, reference: IsoDate) => post<ParseResponse>('/api/leave/parse', { text, reference }),
  overview: (periodId: string) => get<Overview>(`/api/periods/${periodId}/overview`),
  rota: (periodId: string) => get<PublishedRota>(`/api/periods/${periodId}/rota`),
  /** month: YYYY-MM */
  timetable: (month: string) => get<TimetableMonth>(`/api/timetable${q({ month })}`),
  /** Yesterday, today and tomorrow of every rota, for Home. */
  onCallNow: () => get<TimetableRange>('/api/oncall/now'),
  timetableFile: (month: string, type: 'xlsx' | 'pdf') => `${API}/api/timetable.${type}${q({ month })}`,
  swaps: () => get<Swap[]>('/api/swaps'),
  requestSwap: (runId: string, fromDate: IsoDate, toDate: IsoDate, note: string | null) =>
    post<Swap>('/api/swaps', { runId, fromDate, toDate, note }),
  acceptSwap: (id: string) => post<void>(`/api/swaps/${id}/accept`),
  declineSwap: (id: string) => post<void>(`/api/swaps/${id}/decline`),
  cancelSwap: (id: string) => post<void>(`/api/swaps/${id}/cancel`),
  notifications: () => get<Notifications>('/api/notifications'),
  readNotification: (id: number) => post<void>(`/api/notifications/${id}/read`),
  readAllNotifications: () => post<void>('/api/notifications/read-all'),
  /** toFacility: to the sender's hospital admins; otherwise about the app, to the masters. */
  sendFeedback: (category: FeedbackCategory, message: string, page: string | null, toFacility: boolean) =>
    post<{ id: number }>('/api/feedback', { category, message, page, toFacility }),
  facilities: () => get<Facility[]>('/api/facilities'),

  profile: {
    get: () => get<EtapProfile>('/api/profile'),
    save: (p: ProfileInput) => put<EtapProfile>('/api/profile', p),
    verify: (password: string, confirm: boolean) => post<EtapProfile>('/api/profile/verify', { password, confirm }),
  },

  /** ETAP claim for a month (yyyy-MM). The PDF is built on request and never stored. */
  etap: {
    get: (month: string) => get<EtapClaim>(`/api/etap${q({ month })}`),
    save: (month: string, rows: EtapRowInput[]) => put<EtapClaim>(`/api/etap${q({ month })}`, { rows }),
    pdfUrl: (month: string) => `${API}/api/etap/pdf${q({ month })}`,
  },

  /** The on-call case log (patient data: never put any of it in a URL). month = yyyy-MM. */
  cases: {
    list: (month: string, personId?: string) => get<OnCallCase[]>(`/api/cases${q({ month, personId })}`),
    create: (c: CaseInput) => post<{ id: string }>('/api/cases', c),
    update: (id: string, c: CaseInput) => put<void>(`/api/cases/${id}`, c),
    remove: (id: string) => del<void>(`/api/cases/${id}`),
    /** The WhatsApp passover message for the department group. */
    whatsapp: (id: string) => get<{ text: string }>(`/api/cases/${id}/whatsapp`),
    import: (csv: string, commit: boolean, defaultPersonId: string | null) =>
      post<CaseImportResult>('/api/cases/import', { csv, commit, defaultPersonId }),
    /** One month (yyyy-MM), or a whole year when `year` is given. */
    exportUrl: (month: string, personId?: string, year?: number) =>
      `${API}/api/cases/export.xlsx${q(year ? { year: String(year), personId } : { month, personId })}`,
  },

  /** Private document storage (Cloudflare R2). Use uploadDocument / openDocument below rather than these directly. */
  documents: {
    uploadUrl: (kind: DocumentKind, fileName: string, contentType: string, fileSize: number) =>
      post<UploadTicket>('/api/documents/upload-url', { kind, fileName, contentType, fileSize }),
    complete: (id: string) => post<StoredDocument>(`/api/documents/${id}/complete`),
    get: (id: string) => get<StoredDocument>(`/api/documents/${id}`),
    downloadUrl: (id: string, inline = false) =>
      get<{ downloadUrl: string; expiresInSeconds: number }>(`/api/documents/${id}/download-url${q({ inline: inline ? 'true' : undefined })}`),
    remove: (id: string) => del<void>(`/api/documents/${id}`),
    /** The current user manual, or null when none has been uploaded (the API answers 204; react-query rejects undefined). */
    manual: async () => (await get<StoredDocument | undefined>('/api/documents/manual')) ?? null,
  },
  leaveRules: (periodId: string, personId: string) => get<LeaveRules>(`/api/periods/${periodId}/leave-rules${q({ personId })}`),

  auth: {
    me: () => get<Me>('/api/auth/me'),
    login: (email: string, password: string, rememberMe = false) => post<Me>('/api/auth/login', { email, password, rememberMe }),
    logout: () => post<void>('/api/auth/logout'),
    changePassword: (currentPassword: string, newPassword: string) =>
      post<Me>('/api/auth/change-password', { currentPassword, newPassword }),
    forgot: (email: string) => post<void>('/api/auth/forgot', { email }),
    reset: (token: string, newPassword: string) => post<void>('/api/auth/reset', { token, newPassword }),
    /** Master only: the hospital to work in (null = none). */
    setFacility: (facilityId: string | null) => post<Me>('/api/auth/facility', { facilityId }),
  },

  admin: {
    /** Masters only (they belong to no hospital); a hospital's people are managed with people/createPerson/updatePerson. */
    masters: () => get<Account[]>('/api/admin/accounts'),
    addMaster: (m: { name: string; email: string }) => post<InviteResult>('/api/admin/accounts', m),
    updateMaster: (id: string, m: { name: string; email: string; enabled: boolean }) => put<void>(`/api/admin/accounts/${id}`, m),
    /** New temporary password for anyone (master view). */
    resendInvite: (id: string) => post<InviteResult>(`/api/admin/accounts/${id}/resend`),
    /** New temporary password for someone in the current hospital. */
    resendPersonInvite: (id: string) => post<InviteResult>(`/api/admin/people/${id}/resend`),

    tally: () => get<TallyRow[]>('/api/admin/tally'),
    saveTally: (rows: { personId: string; weekday: number; weekendHoliday: number; dayCallWeeks?: number }[]) => put<TallyRow[]>('/api/admin/tally', rows),

    people: () => get<AdminPerson[]>('/api/admin/people'),
    createPerson: (p: UpsertPerson) => post<SavePersonResult>('/api/admin/people', p),
    updatePerson: (id: string, p: UpsertPerson) => put<SavePersonResult>(`/api/admin/people/${id}`, p),
    importPeople: (csv: string, commit: boolean) => post<ImportResult>('/api/admin/people/import', { csv, commit }),
    deletePerson: (id: string) => del<void>(`/api/admin/people/${id}`),
    transferTargets: () => get<TransferTarget[]>('/api/admin/people/transfer-targets'),
    transferPerson: (id: string, facilityId: string) =>
      post<{ newId: string; hospital: string }>(`/api/admin/people/${id}/transfer`, { facilityId }),
    reorder: (ids: string[]) => post<void>('/api/admin/people/reorder', { ids }),

    states: () => get<State[]>('/api/admin/states'),
    createState: (name: string, weekendDays?: number[]) => post<string>('/api/admin/states', { name, weekendDays }),
    updateState: (id: string, name: string, weekendDays?: number[]) => put<void>(`/api/admin/states/${id}`, { name, weekendDays }),

    suratArahan: () => get<SuratArahan[]>('/api/admin/surat-arahan'),
    addSuratArahan: (documentId: string, effectiveFrom: IsoDate, reference: string | null) =>
      post<{ id: string }>('/api/admin/surat-arahan', { documentId, effectiveFrom, reference }),
    deleteSuratArahan: (id: string) => del<void>(`/api/admin/surat-arahan/${id}`),
    deleteState: (id: string) => del<void>(`/api/admin/states/${id}`),
    createDistrict: (name: string, stateId: string) => post<string>('/api/admin/districts', { name, stateId }),
    updateDistrict: (id: string, name: string, stateId: string) => put<void>(`/api/admin/districts/${id}`, { name, stateId }),
    deleteDistrict: (id: string) => del<void>(`/api/admin/districts/${id}`),

    createFacility: (f: UpsertFacility) => post<string>('/api/admin/facilities', f),
    updateFacility: (id: string, f: UpsertFacility) => put<void>(`/api/admin/facilities/${id}`, f),
    deleteFacility: (id: string) => del<void>(`/api/admin/facilities/${id}`),
    emailSettings: () => get<EmailSettings>('/api/admin/settings/email'),
    setEmailEnabled: (enabled: boolean) => put<EmailSettings>('/api/admin/settings/email', { enabled }),

    clinics: () => get<Clinic[]>('/api/admin/clinics'),
    createClinic: (c: UpsertClinic) => post<string>('/api/admin/clinics', c),
    updateClinic: (id: string, c: UpsertClinic) => put<void>(`/api/admin/clinics/${id}`, c),
    deleteClinic: (id: string) => del<void>(`/api/admin/clinics/${id}`),
    clinicBlockedDays: () => get<ClinicBlockedDay[]>('/api/admin/clinics/blocked-days'),
    blockClinicDays: (id: string, dates: IsoDate[], reason: string | null) =>
      post<void>(`/api/admin/clinics/${id}/blocked-days`, { dates, reason }),
    unblockClinicDay: (id: string, date: IsoDate) => del<void>(`/api/admin/clinics/${id}/blocked-days/${date}`),

    periods: () => get<Period[]>('/api/admin/periods'),
    createPeriod: (p: UpsertPeriod) => post<Period>('/api/admin/periods', p),
    updatePeriod: (id: string, p: UpsertPeriod) => put<Period>(`/api/admin/periods/${id}`, p),
    deletePeriod: (id: string) => del<void>(`/api/admin/periods/${id}`),
    lock: (id: string) => post<Period>(`/api/admin/periods/${id}/lock`),
    unlock: (id: string) => post<Period>(`/api/admin/periods/${id}/unlock`),
    setManualRota: (duty: Duty, manual: boolean) => put<void>('/api/admin/periods/manual', { duty, manual }),
    points: (id: string) => get<PointsRow[]>(`/api/admin/periods/${id}/points`),
    grantPoints: (id: string, personId: string, points: number, reason: string | null) =>
      put<void>(`/api/admin/periods/${id}/points/${personId}`, { points, reason }),
    periodDays: (id: string) => get<PeriodDay[]>(`/api/admin/periods/${id}/days`),
    upsertPeriodDay: (id: string, d: PeriodDay) => put<void>(`/api/admin/periods/${id}/days`, d),
    deletePeriodDay: (id: string, d: PeriodDay) => del<void>(`/api/admin/periods/${id}/days/${d.kind}/${d.date}`),
    copyMasterDays: (id: string) => post<{ added: number }>(`/api/admin/periods/${id}/days/copy-master`),

    peakDays: () => get<Holiday[]>('/api/admin/peak-days'),
    upsertPeakDay: (h: Holiday) => put<void>('/api/admin/peak-days', h),
    deletePeakDay: (date: IsoDate) => del<void>(`/api/admin/peak-days/${date}`),

    holidays: () => get<Holiday[]>('/api/admin/holidays'),
    upsertHoliday: (h: Holiday) => put<void>('/api/admin/holidays', h),
    bulkHolidays: (text: string, reference: IsoDate, name: string) =>
      post<{ added: number }>('/api/admin/holidays/bulk', { text, reference, name }),
    deleteHoliday: (date: IsoDate) => del<void>(`/api/admin/holidays/${date}`),

    generate: (periodId: string, seed?: number) => post<RunDetail>(`/api/admin/periods/${periodId}/generate`, { seed: seed ?? null }),
    runs: (periodId: string) => get<Run[]>(`/api/admin/periods/${periodId}/runs`),
    run: (id: string) => get<RunDetail>(`/api/admin/runs/${id}`),
    /** through: also every day up to that date in the same slot (a specialist's block). */
    override: (runId: string, date: IsoDate, personId: string | null, slot: ShiftSlot = 'OnCall', through?: IsoDate | null) =>
      put<OverrideResponse>(`/api/admin/runs/${runId}/assignments/${date}${q({ kind: slot === 'OnCall' ? undefined : slot })}`, { personId, through: through ?? null }),
    changePublished: (runId: string, body: { kind: 'swap' | 'replace'; dateA: IsoDate; dateB?: IsoDate | null; personId?: string | null; force?: boolean; slot?: ShiftSlot }) =>
      post<PublishedChangeResponse>(`/api/admin/runs/${runId}/published-change`, body),
    publish: (runId: string) => post<void>(`/api/admin/runs/${runId}/publish`),
    /** What to look at before publishing (never blocks). */
    runChecks: (runId: string) => get<{ date: IsoDate | null; text: string }[]>(`/api/admin/runs/${runId}/checks`),
    sendForReview: (runId: string, swapDeadline: IsoDate | null) => post<void>(`/api/admin/runs/${runId}/review`, { swapDeadline }),
    withdrawReview: (runId: string) => post<void>(`/api/admin/runs/${runId}/withdraw-review`),
    unpublish: (runId: string) => post<void>(`/api/admin/runs/${runId}/unpublish`),
    deleteRun: (runId: string) => del<void>(`/api/admin/runs/${runId}`),

    leaveApprovals: (personId?: string) => get<LeaveApproval[]>(`/api/admin/leave-approvals${q({ personId })}`),
    createLeaveApprovals: (a: LeaveApprovalBatchRequest) => post<LeaveApprovalBatchResult>('/api/admin/leave-approvals/batch', a),
    updateLeaveApproval: (id: string, a: UpsertLeaveApproval) => put<LeaveApprovalResult>(`/api/admin/leave-approvals/${id}`, a),
    deleteLeaveApproval: (id: string) => del<void>(`/api/admin/leave-approvals/${id}`),
    leaveRequests: (status?: LeaveRequestStatus) => get<LeaveRequestRange[]>(`/api/admin/leave-requests${q({ status })}`),
    approveLeaveRequest: (id: string, note?: string) =>
      post<DecideLeaveRequestResult>(`/api/admin/leave-requests/ranges/${id}/approve`, { note: note || null }),
    rejectLeaveRequest: (id: string, note: string) => post<DecideLeaveRequestResult>(`/api/admin/leave-requests/ranges/${id}/reject`, { note }),

    audit: ({ page, pageSize, ...f }: AuditQuery) =>
      get<AuditPage>(`/api/admin/audit${q({ ...f, page: page?.toString(), pageSize: pageSize?.toString() })}`),
    auditFilters: () => get<AuditFilters>('/api/admin/audit/filters'),

    /** facilityId: one hospital's reports (masters outside a hospital); otherwise the current hospital's. */
    reportArchive: (facilityId?: string) => get<ReportArchive>(`/api/admin/reports${q({ facilityId })}`),
    archiveReport: (runId: string) => post<ArchivedReport>(`/api/admin/runs/${runId}/report/archive`),

    feedback: ({ page, pageSize, ...f }: FeedbackQuery) =>
      get<FeedbackPage>(`/api/admin/feedback${q({ ...f, page: page?.toString(), pageSize: pageSize?.toString() })}`),
    resolveFeedback: (id: number) => post<void>(`/api/admin/feedback/${id}/resolve`),
    reopenFeedback: (id: number) => post<void>(`/api/admin/feedback/${id}/reopen`),

    exports: {
      timetable: (runId: string) => `${API}/api/admin/runs/${runId}/timetable.xlsx`,
      report: (runId: string) => `${API}/api/admin/runs/${runId}/report.pdf`,
      tally: () => `${API}/api/admin/tally/export.xlsx`,
      leave: (periodId: string) => `${API}/api/admin/periods/${periodId}/leave.xlsx`,
    },
  },
}

const EXTENSION_TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

/**
 * Uploads a file to private storage and returns its record once the server has checked it. Reusable for any feature:
 * keep the returned `id` on your own record (and ask the API to attach it to that record).
 */
export async function uploadDocument(file: File, kind: DocumentKind): Promise<StoredDocument> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  const contentType = EXTENSION_TYPES[ext]
  if (!contentType) throw new ApiError(400, 'Only PDF, PNG, JPG or DOCX files can be uploaded.')

  const ticket = await api.documents.uploadUrl(kind, file.name, contentType, file.size)
  // No cookies here: the signed link is the credential, and it goes to R2, not to this app.
  const put = await fetch(ticket.uploadUrl, { method: ticket.method, headers: ticket.requiredHeaders, body: file })
  if (!put.ok) throw new ApiError(put.status, 'The file could not be uploaded. Please try again.')
  return api.documents.complete(ticket.documentId)
}

/** Opens a stored document in a new tab (PDFs and images show in the browser) through a short-lived link. */
export async function openDocument(id: string): Promise<void> {
  const { downloadUrl } = await api.documents.downloadUrl(id, true)
  window.open(downloadUrl, '_blank', 'noopener')
}

/** Saves a stored document to disk (not inline) through a short-lived link. */
export async function downloadDocument(id: string): Promise<void> {
  const { downloadUrl } = await api.documents.downloadUrl(id, false)
  window.location.assign(downloadUrl)
}
