import {
  ActionIcon, Alert, Badge, Button, Chip, Divider, Group, Paper, Progress, SegmentedControl, Select, SimpleGrid, Stack, Text,
  TextInput, Title, Tooltip,
} from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { modals } from '@mantine/modals'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IconBeach, IconCalendarPlus, IconCalendarTime, IconDeviceFloppy, IconEraser, IconInfoCircle, IconKeyboard,
  IconLock, IconPlaneDeparture, IconStar, IconTrash,
} from '@tabler/icons-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, type ConfirmedLeave, type Entries, type IsoDate, type Period } from '../api'
import { isAdmin, isManualRota, useMe } from '../auth'
import { ErrorBox, Legend, Loading, PageHeader, PeriodSelect, StatCard, StatusBadge } from '../components/common'
import { defaultPeriod, notifyError, notifyOk, notifyWarning, pick } from '../lib'
import { MonthGrid } from '../components/MonthGrid'
import { dayOfWeek, diffDays, eachDay, formatCountdown, formatLong, formatMoment, formatRange, isFuture, monthsBetween, todayIso, toRanges } from '../dates'
import { dayCap, dayKind, usage } from '../leaveRules'
import { useDuty } from '../auth'

/** Counts down to the moment leave opens, then refreshes the page's data so the editor unlocks by itself. */
function OpensCountdown({ opensAt, name, onOpen }: { opensAt: string; name: string; onOpen: () => void }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const done = Date.parse(opensAt) <= now
  useEffect(() => { if (done) onOpen() }, [done])   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Alert color="blue" icon={<IconCalendarTime />} title={`${name} opens ${formatMoment(opensAt)}`}>
      <Text size="sm">You can enter your leave from then. You'll also get a notification and an email when it opens.</Text>
      <Text fw={500} size="xl" mt={4} aria-live="off" style={{ fontVariantNumeric: 'tabular-nums' }}>{done ? 'Opening…' : `Opens in ${formatCountdown(opensAt, now)}`}</Text>
    </Alert>
  )
}

/** Small badge for a points change: green "+3" for rewards/extra, red "−2" for costs. */
function PointBadge({ value, unit = 'pt', tip }: { value: number; unit?: string; tip?: string }) {
  const color = value > 0 ? 'green' : value < 0 ? 'red' : 'gray'
  const badge = (
    <Badge size="sm" radius="sm" variant="light" color={color}
      style={{ verticalAlign: 'middle', textTransform: 'none', flexShrink: 0, overflow: 'visible' }}
      styles={{ label: { overflow: 'visible', textOverflow: 'clip' } }}>
      {value < 0 ? '−' : '+'}{Math.abs(value)} {unit}
    </Badge>
  )
  return tip ? <Tooltip label={tip} events={{ hover: true, focus: true, touch: true }}>{badge}</Tooltip> : badge
}

type Mode = 'leave' | 'preferred'

const NOTE_PRESETS = ['Annual', 'Overseas', 'Maternity', 'Course', 'Emergency']

interface Draft {
  leave: Map<IsoDate, string | null>
  preferred: Set<IsoDate>
}

const toDraft = (e: Entries): Draft => ({
  leave: new Map(e.leave.map(l => [l.date, l.note])),
  preferred: new Set(e.preferred),
})

const toEntries = (d: Draft, revision?: string | null): Entries => ({
  revision,
  leave: [...d.leave].sort(([a], [b]) => a.localeCompare(b)).map(([date, note]) => ({ date, note })),
  preferred: [...d.preferred].sort(),
})

const sameDraft = (a: Draft, b: Draft) => JSON.stringify(toEntries(a)) === JSON.stringify(toEntries(b))

/** Confirmed-leave days in the period, with their reason. */
const confirmedDays = (ranges: ConfirmedLeave[] | undefined, period: Period) => {
  const out = new Map<IsoDate, string>()
  for (const c of ranges ?? [])
    for (const d of eachDay(c.startDate, c.endDate)) if (d >= period.startDate && d <= period.endDate) out.set(d, c.reason)
  return out
}

/** Your own leave (My leave). With `manage`: anyone's on the rota picked in the switcher (Manage > Enter leave). */
export function LeavePage({ manage = false }: { manage?: boolean }) {
  const me = useMe().data
  const admin = isAdmin(me)
  const [chosenPersonId, setPersonId] = useState<string | null>(null)
  const [chosenPeriodId, setPeriodId] = useState<string | null>(null)

  const people = useQuery({ queryKey: ['people'], queryFn: api.people, enabled: manage })
  const periods = useQuery({ queryKey: ['periods'], queryFn: () => api.periods() })
  // Only the admin's period list says who was left out of a period.
  const adminPeriods = useQuery({ queryKey: ['admin', 'periods'], queryFn: api.admin.periods, enabled: manage })

  const managed = useDuty().duty
  const duty = manage ? managed : me?.duty
  const visiblePeriods = useMemo(() => (periods.data ?? []).filter(p => p.status !== 'Published' && p.duty === duty), [periods.data, duty])
  const period = pick(visiblePeriods, chosenPeriodId, defaultPeriod(visiblePeriods))
  const periodId = period?.id ?? null
  // Officers the admin left out of the chosen period are not offered (leave is closed for them).
  const leftOut = useMemo(
    () => new Set(adminPeriods.data?.find(p => p.id === periodId)?.excludedPersonIds ?? []), [adminPeriods.data, periodId])
  const onDuty = (people.data ?? []).filter(p => p.duty === duty)
  const chosen = chosenPersonId && onDuty.some(p => p.id === chosenPersonId) ? chosenPersonId : null
  const personId = !manage ? me?.personId ?? null : chosen && !leftOut.has(chosen) ? chosen : null
  const editingOther = manage && personId !== null && personId !== me?.personId

  if (people.isLoading || periods.isLoading) return <Loading />
  if (people.error) return <ErrorBox error={people.error} />
  if (periods.error) return <ErrorBox error={periods.error} />

  return (
    <Stack gap="lg">
      {manage ? (
        <Group align="flex-end" gap="md" wrap="wrap">
          <Select label="Person" placeholder="Pick a person" searchable w={340} allowDeselect={false} value={personId} onChange={setPersonId}
            data={onDuty.filter(p => !leftOut.has(p.id)).map(p => ({ value: p.id, label: `${p.name} (${p.code})${p.id === me?.personId ? ' – you' : ''}` }))} />
          {visiblePeriods.length > 1 && <PeriodSelect periods={visiblePeriods} value={periodId} onChange={setPeriodId} />}
        </Group>
      ) : (
        <PageHeader title="My leave" description="Mark leave and preferred on-call days on the calendar.">
          {visiblePeriods.length > 1 && <PeriodSelect periods={visiblePeriods} value={periodId} onChange={setPeriodId} />}
        </PageHeader>
      )}

      {editingOther && (
        <Alert color="blue" icon={<IconInfoCircle />} title="Editing on someone's behalf">
          As an admin, the leave limits and the deadline don't apply to changes you make here (you'll get a warning when you go past them), but at least one person must stay available each day.
        </Alert>
      )}

      {!period && (
        <Alert icon={<IconInfoCircle />} title="No rota period is open for leave">
          {isManualRota(me, duty) ? 'This rota is assigned by hand, so there is no leave to enter.'
            : manage ? 'Open a period for this rota under Periods & holidays.'
            : "The admin hasn't opened the next period yet. Check the Rota page for published rotas."}
        </Alert>
      )}

      {!personId && period && (
        <Alert icon={<IconInfoCircle />} title="Pick a person">
          Choose a person above to see and edit their leave for {period.name}.
          {leftOut.size > 0 && ` ${leftOut.size} not included in this rota and are not listed.`}
        </Alert>
      )}

      {personId && period && (
        <PersonLeave key={`${personId}:${period.id}`} personId={personId} period={period} byAdmin={admin} />
      )}
    </Stack>
  )
}

function PersonLeave({ personId, period, byAdmin }: { personId: string; period: Period; byAdmin: boolean }) {
  const entries = useQuery({ queryKey: ['entries', personId, period.id], queryFn: () => api.entries(personId, period.id) })

  if (entries.isLoading) return <Loading />
  if (entries.error) return <ErrorBox error={entries.error} />
  // The editor owns the draft from here on; it starts from what was loaded.
  return <LeaveEditor personId={personId} period={period} initial={entries.data!} byAdmin={byAdmin} />
}

/** byAdmin: an admin editing (anyone's) leave – no limits and no deadline, like the server. */
function LeaveEditor({ personId, period, initial, byAdmin }: { personId: string; period: Period; initial: Entries; byAdmin: boolean }) {
  const qc = useQueryClient()
  const profile = useQuery({ queryKey: ['person', personId], queryFn: () => api.person(personId) })
  const holidays = useQuery({
    queryKey: ['holidays', period.startDate, period.endDate],
    queryFn: () => api.holidays(period.startDate, period.endDate),
  })
  const rules = useQuery({ queryKey: ['leaveRules', period.id, personId], queryFn: () => api.leaveRules(period.id, personId) })

  const [draft, setDraft] = useState<Draft>(() => toDraft(initial))
  const [saved, setSaved] = useState<Draft>(() => toDraft(initial))
  const [confirmedRanges, setConfirmedRanges] = useState(initial.confirmed ?? [])
  // What we last loaded or saved: sent back so the server can tell if another device changed the leave meanwhile.
  const [revision, setRevision] = useState(initial.revision)
  const confirmed = useMemo(() => confirmedDays(confirmedRanges, period), [confirmedRanges, period])

  const holidayMap = useMemo(() => new Map((holidays.data ?? []).map(h => [h.date, h.name])), [holidays.data])
  const peakMap = useMemo(() => new Map((rules.data?.peaks ?? []).map(h => [h.date, h.name])), [rules.data])
  const kindOf = useCallback((d: IsoDate) => dayKind(d, holidayMap, peakMap), [holidayMap, peakMap])

  // Days where the leave cap is reached. Days you already saved stay yours (first come, first served).
  const full = useMemo(() => {
    const r = rules.data
    if (!r || byAdmin) return new Set<IsoDate>()
    return new Set(eachDay(period.startDate, period.endDate)
      .filter(d => !saved.leave.has(d) && !confirmed.has(d) && (r.othersOff[d] ?? 0) >= dayCap(kindOf(d), r, d)))
  }, [rules.data, byAdmin, period.startDate, period.endDate, saved.leave, confirmed, kindOf])
  const [mode, setMode] = useState<Mode>('leave')
  const [note, setNote] = useState<string | null>('Annual')
  const [customNote, setCustomNote] = useState('')

  // Weekdays the admin blocked for this officer (e.g. every Sunday): nothing to mark there.
  const blocked = useMemo(() => {
    const weekdays = profile.data?.blockedWeekdays ?? []
    // Clinic event days: nobody from the officer's clinic can be on call, each with its own reason.
    const clinicDays = (profile.data?.clinicBlockedDays ?? []).filter(c => c.date >= period.startDate && c.date <= period.endDate)
    if (weekdays.length === 0 && clinicDays.length === 0) return undefined
    const days = new Set(eachDay(period.startDate, period.endDate).filter(d => weekdays.includes(dayOfWeek(d))))
    const reasons = new Map<IsoDate, string | null>()
    for (const c of clinicDays) { days.add(c.date); reasons.set(c.date, c.reason ?? 'Clinic event') }
    return { days, reason: profile.data?.blockedReason ?? null, reasons }
  }, [profile.data, period.startDate, period.endDate])

  const dirty = !sameDraft(draft, saved)
  // Left out of this period's rota by the admin: nothing to enter.
  const excluded = !!initial.excluded && !byAdmin
  const readOnly = (!period.isEditable && !byAdmin) || excluded
  const notYetOpen = !byAdmin && !excluded && isFuture(period.opensAt)
  const effectiveNote = note === 'Other' ? (customNote.trim() || null) : note

  // Warn before closing the tab with unsaved changes.
  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const save = useMutation({
    mutationFn: () => api.saveEntries(personId, period.id, toEntries(draft, revision)),
    onSuccess: data => {
      setDraft(toDraft(data))
      setSaved(toDraft(data))
      setConfirmedRanges(data.confirmed ?? [])
      setRevision(data.revision)
      qc.setQueryData(['entries', personId, period.id], data)
      qc.invalidateQueries({ queryKey: ['overview', period.id] })
      qc.invalidateQueries({ queryKey: ['leaveRules', period.id] })
      qc.invalidateQueries({ queryKey: ['notifications'] })   // the server marks this period's "leave open" notices read
      notifyOk(`${data.leave.length} leave day(s) and ${data.preferred.length} preferred day(s) saved.`)
      // An admin's save went past the leave limits: saved anyway, but say which.
      if (data.warnings?.length) notifyWarning(data.warnings.join(' '), 'Saved over the leave limits')
    },
    onError: e => {
      // Saved from another device since this page loaded: show the latest and let the officer check it.
      if (e instanceof ApiError && e.problem?.code === 'stale' && e.problem.entries) {
        const latest = e.problem.entries
        setDraft(toDraft(latest))
        setSaved(toDraft(latest))
        setConfirmedRanges(latest.confirmed ?? [])
        setRevision(latest.revision)
        qc.setQueryData(['entries', personId, period.id], latest)
        notifyError(new Error('Your leave changed on another device. We’ve loaded the latest; check it and save again.'), 'Not saved')
        return
      }
      // Someone may have taken a day since this page loaded: refresh caps and "Full" days, keep the draft.
      qc.invalidateQueries({ queryKey: ['leaveRules', period.id] })
      // 409: the period was locked (or the deadline passed) since this page loaded: refresh it so the calendar goes read-only.
      if (e instanceof ApiError && e.status === 409) qc.invalidateQueries({ queryKey: ['periods'] })
      notifyError(e, 'Could not save')
    },
  })

  /** Apply add/remove for a set of days in the current mode. */
  const paint = useCallback((dates: IsoDate[], add: boolean) => {
    setDraft(d => {
      const leave = new Map(d.leave)
      const preferred = new Set(d.preferred)
      for (const date of dates) {
        if (confirmed.has(date)) continue   // confirmed leave is the admin's
        if (mode === 'leave') {
          if (add && full.has(date)) continue
          if (add) { leave.set(date, effectiveNote); preferred.delete(date) } else leave.delete(date)
        } else {
          if (add) { preferred.add(date); leave.delete(date) } else preferred.delete(date)
        }
      }
      return { leave, preferred }
    })
  }, [mode, effectiveNote, full, confirmed])

  // Drag painting: the first day decides add vs remove; dragging across days (and months) continues.
  // Fast pointer moves can skip cells, so every day between the last painted day and the current one is filled.
  const dragAdd = useRef<boolean | null>(null)
  const dragLast = useRef<IsoDate | null>(null)
  useEffect(() => {
    const stop = () => { dragAdd.current = null; dragLast.current = null }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [])

  const isSelected = (date: IsoDate) => (mode === 'leave' ? draft.leave.has(date) : draft.preferred.has(date))
  const onDayDown = (date: IsoDate) => {
    dragAdd.current = !isSelected(date)
    dragLast.current = date
    paint([date], dragAdd.current)
  }
  const onDayEnter = (date: IsoDate) => {
    if (dragAdd.current === null || dragLast.current === null) return
    const [from, to] = dragLast.current < date ? [dragLast.current, date] : [date, dragLast.current]
    paint(eachDay(from, to).filter(d => d >= period.startDate && d <= period.endDate), dragAdd.current)
    dragLast.current = date
  }

  const months = monthsBetween(period.startDate, period.endDate)
  const today = todayIso()

  const totals = profile.data?.totalsKnown ? profile.data.totals : undefined

  // Same rule as the server: end within budget, unless already over, then only removing days is allowed.
  const r = rules.data
  const used = r && usage(draft.leave.keys(), r, kindOf)
  const was = r && usage(saved.leave.keys(), r, kindOf)
  // Confirmed leave reduces both by the share of the period it covers.
  const budget = r ? r.budget + r.extra + r.reward - r.pointsDeducted : 0
  const allowance = r ? r.weekdayAllowance - r.weekdaysDeducted : 0
  const showBudget = !readOnly && !!r && !!used
  const unchanged = draft.leave.size === saved.leave.size && [...draft.leave.keys()].every(d => saved.leave.has(d))
  const overPoints = !byAdmin && !!used && !!was && used.points > budget && !unchanged && used.points >= was.points
  const overWeekdays = !byAdmin && !!used && !!was && !!r && used.weekdays > allowance && !unchanged && used.weekdays >= was.weekdays
  const alreadyOver = !!was && (was.points > budget || was.weekdays > allowance)
  const limitError = overPoints
    ? (used!.points > was!.points
      ? `Not enough points (${used!.points} needed, ${budget} available). Ask the admin for extra points.`
      : `You are over your points (${used!.points} of ${budget}). You can only remove days until you are within budget.`)
    : overWeekdays
      ? (used!.weekdays > was!.weekdays
        ? `Too many weekdays (${used!.weekdays} marked, at most ${allowance}).`
        : `You are over your weekdays (${used!.weekdays} of ${allowance}). You can only remove days until you are within the allowance.`)
      : null
  // The limits couldn't be loaded, so nothing can be checked: don't allow a save (the server checks too).
  const rulesMissing = !byAdmin && !readOnly && !r

  return (
    <Stack gap="md" pb={dirty ? 80 : 0}>
      {!byAdmin && alreadyOver && !readOnly && (
        <Alert color="orange" icon={<IconInfoCircle />} title="You are over your leave limit">
          Your saved leave is over your points ({was!.points} of {budget}) or weekday allowance ({was!.weekdays} of {allowance}),
          for example because the admin changed it for you. You can remove days, but not swap or add them until you are within the limit.
        </Alert>
      )}
      <SimpleGrid cols={{ base: 1, sm: 2, lg: showBudget ? 4 : 2 }} spacing="md">
        <StatCard label={period.name}>
          <Text fw={500} mt={2} style={{ fontVariantNumeric: 'tabular-nums' }}>{formatLong(period.startDate)} – {formatLong(period.endDate)}</Text>
          <Group gap={8} mt={4} wrap="wrap">
            <StatusBadge status={period.status} opensAt={period.opensAt} />
          <Text size="sm" c={readOnly ? 'red.8' : 'var(--text-2)'}>
            {readOnly
              ? excluded ? 'Not included in this rota'
                : notYetOpen ? `Opens ${formatMoment(period.opensAt!)}`
                : period.status === 'Open' ? 'Deadline passed – leave is closed' : 'Locked – leave is closed'
              : period.leaveDeadline ? `Edit until ${formatLong(period.leaveDeadline)}` : 'Open for leave'}
          </Text>
          </Group>
        </StatCard>
        {showBudget && r && used && (
          <>
            <StatCard color={overPoints ? 'red' : undefined} label="Leave points" value={`${used.points} / ${budget}`}
              hint="Weekend, PH and peak days">
              <Group gap={4} mt={6} mih={22}>
                <PointBadge value={-r.pointsDeducted} unit="CL" tip="Confirmed leave: points taken off for it" />
                <PointBadge value={r.extra} unit="EX" tip={r.extra > 0 ? (r.extraReason || 'Extra points from the admin') : 'Extra points from the admin: none'} />
                <PointBadge value={r.reward} unit="RW" tip={r.reward > 0 ? `Reward for ${r.rewardDetail} in ${r.rewardFrom}` : 'Reward points from the last rota: none'} />
              </Group>
              <Progress mt={8} size="sm" radius="xl" color={overPoints ? 'red' : 'brand'} value={budget ? Math.min(100, (used.points / budget) * 100) : 100} />
            </StatCard>
            <StatCard color={overWeekdays ? 'red' : undefined} label="Weekdays" value={`${used.weekdays} / ${allowance}`}
              hint="Free, no points">
              <Group gap={4} mt={6} mih={22}>
                <PointBadge value={-r.weekdaysDeducted} unit="CL" tip="Confirmed leave: weekdays taken off for it" />
              </Group>
              <Progress mt={8} size="sm" radius="xl" color={overWeekdays ? 'red' : 'brand'}
                value={allowance ? Math.min(100, (used.weekdays / allowance) * 100) : 100} />
            </StatCard>
          </>
        )}
        <StatCard label="On-call shifts done" value={totals?.total ?? '–'}
          hint={totals ? `${totals.weekday} weekday, ${totals.weekendHoliday} weekend and PH` : 'No history yet – counted from the first published rota.'} />
      </SimpleGrid>
      {showBudget && r && used && (
        <Group gap="md" wrap="wrap" mt={-8}>
          <Text size="xs" c="dimmed"><b>CL</b> Confirmed leave</Text>
          <Text size="xs" c="dimmed"><b>EX</b> Extra points</Text>
          <Text size="xs" c="dimmed"><b>RW</b> Reward points</Text>
        </Group>
      )}

      {excluded && (
        <Alert color="blue" icon={<IconInfoCircle />} title="You are not included in this rota">
          The administrator has not included you in the on-call rota for {period.name}. You will not be assigned any shifts in
          this period, and you do not need to enter leave. Please contact the administrator if you believe this is an error.
        </Alert>
      )}

      {notYetOpen && <OpensCountdown opensAt={period.opensAt!} name={period.name} onOpen={() => qc.invalidateQueries()} />}

      {readOnly && !excluded && !notYetOpen && (
        <Alert color="orange" icon={<IconLock />} title="Read only">
          Leave for this period can no longer be changed here. Contact the admin if something is wrong.
        </Alert>
      )}

      {confirmedRanges.length > 0 && (
        <Alert color="gray" icon={<IconPlaneDeparture color="var(--confirmed-text)" />} title="Confirmed leave">
          <Stack gap={4}>
            {confirmedRanges.map(c => (
              <Text key={c.id} size="sm">
                <b>{formatRange([c.startDate, c.endDate])}</b> – {c.reason}{c.reference ? ` (ref. ${c.reference})` : ''}
              </Text>
            ))}
            <Text size="xs" c="dimmed">
              Approved leave entered by the admin. You won't be put on call on these days, and only the admin can change it. It
              doesn't cost points itself, but your points and weekday allowance are reduced by about a third of what those days would have cost as ordinary leave
              {rules.data && rules.data.confirmedDays > 0 && <> ({rules.data.confirmedDays} day(s): <PointBadge value={-rules.data.pointsDeducted} />{' '}
                <PointBadge value={-rules.data.weekdaysDeducted} unit="weekday" />)</>}.
            </Text>
          </Stack>
        </Alert>
      )}

      <Paper className="panel" p="md">
        {!readOnly && (
          <>
            <Stack gap="sm">
              <Group justify="space-between" wrap="wrap" gap="sm">
                <SegmentedControl
                  value={mode}
                  onChange={v => setMode(v as Mode)}
                  color={mode === 'leave' ? 'pink' : 'indigo'}
                  data={[
                    { value: 'leave', label: <Group gap={6} wrap="nowrap"><IconBeach size={16} />Leave</Group> },
                    { value: 'preferred', label: <Group gap={6} wrap="nowrap"><IconStar size={16} />Preferred on-call</Group> },
                  ]}
                />
                <Group gap="xs" wrap="wrap">
                  <RangeAdder period={period} onAdd={dates => paint(dates, true)} />
                  <TypedDates period={period} onAdd={dates => paint(dates, true)} />
                  <Tooltip label={`Remove all ${mode === 'leave' ? 'leave' : 'preferred days'} in this period`}>
                    <Button
                      variant="default"
                      leftSection={<IconEraser size={16} />}
                      onClick={() => modals.openConfirmModal({
                        title: 'Clear everything?',
                        children: <Text size="sm">Remove all your {mode === 'leave' ? 'leave' : 'preferred days'} in {period.name}? Nothing is saved until you press Save.</Text>,
                        labels: { confirm: 'Clear', cancel: 'Cancel' },
                        confirmProps: { color: 'red' },
                        onConfirm: () => paint(eachDay(period.startDate, period.endDate), false),
                      })}
                    >
                      Clear all
                    </Button>
                  </Tooltip>
                </Group>
              </Group>

              {mode === 'leave' && (
                <Group gap="xs" wrap="wrap">
                  <Text size="sm" fw={500}>Note for new leave</Text>
                  <Chip.Group value={note ?? ''} onChange={v => setNote(typeof v === 'string' && v ? v : null)}>
                    <Group gap={6}>
                      {[...NOTE_PRESETS, 'Other'].map(n => <Chip key={n} value={n} size="sm" color="pink">{n}</Chip>)}
                      <Chip value="" size="sm" color="pink">None</Chip>
                    </Group>
                  </Chip.Group>
                  {note === 'Other' && (
                    <TextInput size="xs" placeholder="e.g. luar negara" value={customNote} maxLength={60}
                      onChange={e => setCustomNote(e.currentTarget.value)} w={180} />
                  )}
                </Group>
              )}
              <Group gap={6} wrap="nowrap" align="flex-start">
                <IconInfoCircle size={16} stroke={1.5} color="var(--text-2)" style={{ flexShrink: 0, marginTop: 2 }} />
                <Text size="xs" c="dimmed">
                  Click a day to toggle it, or press and drag across days. <b>{mode === 'leave' ? 'Leave' : 'Preferred'}</b> mode is on.
                  {showBudget && r && <> Leave on a weekend costs <PointBadge value={-r.weekendCost} />, a public holiday <PointBadge value={-r.holidayCost} />, a peak day <PointBadge value={-r.peakCost} />.
                    At most {r.busyDayCap} of {r.onCall} people can be off on a weekend, public holiday or peak day, and {r.weekdayCap} on
                    other days, counting only people who are not on confirmed leave that day – striped days are full. Need more? Ask the admin.</>}
                </Text>
              </Group>
            </Stack>
            <Divider my="md" />
          </>
        )}

        <SimpleGrid cols={{ base: 1, sm: 2, lg: Math.min(3, months.length) }} spacing="xl">
          {months.map(m => (
            <MonthGrid
              key={m}
              month={m}
              min={period.startDate}
              max={period.endDate}
              holidays={holidayMap}
              peaks={peakMap}
              full={readOnly || mode !== 'leave' ? undefined : full}
              blocked={blocked}
              today={today}
              readOnly={readOnly}
              stateOf={date => ({
                leave: draft.leave.has(date), note: draft.leave.get(date), preferred: draft.preferred.has(date),
                confirmed: confirmed.get(date),
              })}
              onDayDown={onDayDown}
              onDayEnter={onDayEnter}
            />
          ))}
        </SimpleGrid>
        <Group gap="lg" mt="md" wrap="wrap">
          <Legend bg="var(--leave-bg)" border="var(--leave-border)" label="Leave" />
          <Legend bg="var(--pref-bg)" border="var(--pref-border)" label="Preferred on-call" />
          {confirmed.size > 0 && <Legend bg="var(--confirmed-bg)" border="var(--confirmed-border)" label="Confirmed leave (admin)" />}
          <Legend bg="var(--weekend-bg)" border="#cbd5e1" label="Weekend" />
          <Text size="xs" c="var(--holiday-text)" fw={500}>PH = public holiday</Text>
          <Text size="xs" c="var(--peak-text)" fw={500}>PEAK = peak day</Text>
        </Group>
      </Paper>

      <Summary draft={draft} readOnly={readOnly} onChange={setDraft} />

      {dirty && !readOnly && (
        <Paper shadow="xl" p="sm" px="md" withBorder pos="fixed" bottom={16} left="50%" radius="xl"
          style={{ transform: 'translateX(-50%)', zIndex: 200, borderColor: limitError ? 'var(--leave-border)' : 'var(--shift-border)' }}>
          <Group gap="sm" wrap="nowrap">
            <Text fw={500} size="sm" c={limitError ? 'red' : undefined}>
              {limitError ?? (rulesMissing ? 'Your leave limits could not be loaded, so you can’t save yet. Reload the page.' : 'You have unsaved changes')}
            </Text>
            <Button variant="default" onClick={() => setDraft(saved)}>Discard</Button>
            <Button leftSection={<IconDeviceFloppy size={18} />} loading={save.isPending} disabled={!!limitError || rulesMissing}
              onClick={() => save.mutate()}>
              Save
            </Button>
          </Group>
        </Paper>
      )}
    </Stack>
  )
}

function RangeAdder({ period, onAdd }: { period: Period; onAdd: (dates: IsoDate[]) => void }) {
  const [range, setRange] = useState<[string | null, string | null]>([null, null])
  return (
    <Group gap={6} wrap="nowrap">
      <DatePickerInput
        type="range"
        placeholder="Pick a date range"
        value={range}
        onChange={v => setRange(v as [string | null, string | null])}
        minDate={period.startDate}
        maxDate={period.endDate}
        defaultDate={period.startDate}
        valueFormat="D MMM"
        numberOfColumns={2}
        w={190}
        clearable
      />
      <Button
        variant="light"
        leftSection={<IconCalendarPlus size={16} />}
        disabled={!range[0] || !range[1]}
        onClick={() => {
          onAdd(eachDay(range[0]!, range[1]!))
          setRange([null, null])
        }}
      >
        Add
      </Button>
    </Group>
  )
}

function TypedDates({ period, onAdd }: { period: Period; onAdd: (dates: IsoDate[]) => void }) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const parse = useMutation({
    mutationFn: () => api.parse(text, period.startDate),
    onSuccess: res => {
      if (res.error) return setError(res.error)
      const inside = res.dates.filter(d => d >= period.startDate && d <= period.endDate)
      if (inside.length < res.dates.length) return setError(`Some dates are outside ${period.name}.`)
      onAdd(inside)
      setText('')
      setError(null)
    },
    onError: e => setError(e instanceof Error ? e.message : String(e)),
  })

  return (
    <Group gap={6} wrap="nowrap" align="flex-start">
      <TextInput
        placeholder="Type dates: 3/10-5/10, 12/10"
        leftSection={<IconKeyboard size={16} />}
        value={text}
        error={error}
        onChange={e => { setText(e.currentTarget.value); setError(null) }}
        onKeyDown={e => { if (e.key === 'Enter' && text.trim()) parse.mutate() }}
        w={250}
      />
      <Button variant="light" disabled={!text.trim()} loading={parse.isPending} onClick={() => parse.mutate()}>Add</Button>
    </Group>
  )
}

/** Leave grouped into consecutive ranges with the same note; notes can be edited per range. */
function Summary({ draft, readOnly, onChange }: { draft: Draft; readOnly: boolean; onChange: (d: Draft) => void }) {
  const leaveRanges = useMemo(() => {
    const out: { from: IsoDate; to: IsoDate; note: string | null }[] = []
    for (const [date, note] of [...draft.leave].sort(([a], [b]) => a.localeCompare(b))) {
      const last = out[out.length - 1]
      if (last && diffDays(last.to, date) === 1 && last.note === note) last.to = date
      else out.push({ from: date, to: date, note })
    }
    return out
  }, [draft.leave])

  const preferredRanges = toRanges(draft.preferred)

  const setNoteFor = (from: IsoDate, to: IsoDate, note: string | null) => {
    const leave = new Map(draft.leave)
    for (const d of eachDay(from, to)) leave.set(d, note)
    onChange({ ...draft, leave })
  }
  const removeLeave = (from: IsoDate, to: IsoDate) => {
    const leave = new Map(draft.leave)
    for (const d of eachDay(from, to)) leave.delete(d)
    onChange({ ...draft, leave })
  }
  const removePreferred = (from: IsoDate, to: IsoDate) => {
    const preferred = new Set(draft.preferred)
    for (const d of eachDay(from, to)) preferred.delete(d)
    onChange({ ...draft, preferred })
  }

  return (
    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
      <Paper className="panel" p="md">
        <Group justify="space-between" mb="xs">
          <Group gap={8}><span className="legend-swatch" style={{ background: 'var(--leave-bg)', borderColor: 'var(--leave-border)' }} /><Title order={5}>Leave</Title></Group>
          <Text size="sm" c="var(--text-2)" style={{ fontVariantNumeric: 'tabular-nums' }}>{draft.leave.size} day(s)</Text>
        </Group>
        {leaveRanges.length === 0 && <Text size="sm" c="dimmed">No leave marked.</Text>}
        <Stack gap={6}>
          {leaveRanges.map(r => (
            <Group key={r.from} justify="space-between" wrap="nowrap" gap="xs">
              <Text size="sm" fw={500} miw={130} style={{ fontVariantNumeric: 'tabular-nums' }}>{formatRange([r.from, r.to])}</Text>
              <Select
                size="xs"
                placeholder="No note"
                data={[...new Set([...NOTE_PRESETS, ...(r.note ? [r.note] : [])])]}
                value={r.note}
                onChange={v => setNoteFor(r.from, r.to, v)}
                clearable
                searchable
                disabled={readOnly}
                w={170}
              />
              {!readOnly && (
                <ActionIcon variant="subtle" color="red" aria-label="Remove" onClick={() => removeLeave(r.from, r.to)}>
                  <IconTrash size={16} />
                </ActionIcon>
              )}
            </Group>
          ))}
        </Stack>
      </Paper>
      <Paper className="panel" p="md">
        <Group justify="space-between" mb="xs">
          <Group gap={8}><span className="legend-swatch" style={{ background: 'var(--pref-bg)', borderColor: 'var(--pref-border)' }} /><Title order={5}>Preferred on-call days</Title></Group>
          <Text size="sm" c="var(--text-2)" style={{ fontVariantNumeric: 'tabular-nums' }}>{draft.preferred.size} day(s)</Text>
        </Group>
        {preferredRanges.length === 0 && (
          <Text size="sm" c="dimmed">None. Switch to “Preferred on-call” mode to mark days you'd like to work.</Text>
        )}
        <Stack gap={6}>
          {preferredRanges.map(r => (
            <Group key={r[0]} justify="space-between" wrap="nowrap">
              <Text size="sm" fw={500} style={{ fontVariantNumeric: 'tabular-nums' }}>{formatRange(r)}</Text>
              {!readOnly && (
                <ActionIcon variant="subtle" color="red" aria-label="Remove" onClick={() => removePreferred(r[0], r[1])}>
                  <IconTrash size={16} />
                </ActionIcon>
              )}
            </Group>
          ))}
        </Stack>
      </Paper>
    </SimpleGrid>
  )
}
