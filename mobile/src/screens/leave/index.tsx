import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { addDays, differenceInCalendarDays, eachDayOfInterval, eachMonthOfInterval, endOfMonth, format, getDay, parseISO } from 'date-fns'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { ApiError } from '@/api/client'
import { useEntries, useHolidays, useLeaveRules, useMe, usePeriods, usePerson, useSaveEntries } from '@/api/queries'
import type { Entries, Period } from '@/api/types'
import { PeriodPicker } from '@/components/period-picker'
import { Button, Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'
import { hapticSelect, hapticSuccess } from '@/utils/haptics'
import { usePullRefresh } from '@/utils/pull-refresh'

import { LeaveRequestsCard } from '@/screens/leave-requests/card'

import { DaySheet } from './day-sheet'
import { applyMany, dayCap, dayCost, dayKind, differing, isFull, leaveBlockedReason, remaining, setDay, spotsLeft, stateOf, usage, type DayKind, type DayState } from './rules'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const KIND_LABEL: Record<DayKind, string> = { weekday: 'Weekday', weekend: 'Weekend', holiday: 'Public holiday', peak: 'Peak day' }

/** Offline = TanStack's online manager (fed by NetInfo in api/cache.ts). */
const useOnline = () => useSyncExternalStore(cb => onlineManager.subscribe(cb), () => onlineManager.isOnline())

export function MyLeave() {
  const me = useMe()
  const periods = usePeriods()
  // Their own rota's only: someone managing several rotas gets them all from the server.
  const own = me.data?.duty
  // Periods open for leave, then locked ones (read-only) until their rota goes to review: the officer can still see what they entered.
  const open = useMemo(
    () => (periods.data ?? []).filter(p => (p.status === 'Open' || p.status === 'Locked') && (!own || (p.duty ?? 'Primary') === own))
      .sort((a, b) => Number(a.status === 'Locked') - Number(b.status === 'Locked') || a.startDate.localeCompare(b.startDate)),
    [periods.data, own],
  )
  // ?period= from a notice (leave open, leave closed) opens that period; cleared after, like the Rota tab.
  const { period: wanted } = useLocalSearchParams<{ period?: string }>()
  const [chosen, setChosen] = useState<string | null>(wanted ?? null)
  const [seen, setSeen] = useState(wanted)
  if (wanted !== seen) {
    setSeen(wanted)
    if (wanted) setChosen(wanted)
  }
  useEffect(() => { if (wanted) router.setParams({ period: undefined }) }, [wanted])
  const period = open.find(p => p.id === chosen) ?? open[0]
  const personId = me.data?.personId

  if (!periods.data && periods.error) return <ErrorState message={periods.error.message} onRetry={() => void periods.refetch()} />
  if (!periods.data || !me.data) return <Text style={[ui.meta, styles.loading]}>Loading...</Text>
  if (!personId) return <Empty title="Not on a rota" hint="Only people on a rota enter leave." />
  // No period to enter leave for: leave requests (trip, CR, relief) can still be made any time.
  if (!period) return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void periods.refetch()} />}>
      <Empty title="No period is open for leave" hint="You can enter leave here once the admin opens the next period." />
      <LeaveRequestsCard />
    </ScrollView>
  )

  return (
    <Editor
      key={period.id}
      period={period}
      personId={personId}
      weekendDays={me.data.facility?.weekendDays ?? [0, 6]}
      picker={
        <PeriodPicker
          periods={open} current={period} onPick={setChosen} label="Leave period"
          status={p => (p.status === 'Locked' ? { label: 'Closed', tone: 'past' }
            : p.opensAt && new Date(p.opensAt) > new Date() ? { label: `Opens ${format(new Date(p.opensAt), 'd MMM')}`, tone: 'review' }
            : { label: p.leaveDeadline ? `Until ${format(parseISO(p.leaveDeadline), 'd MMM')}` : 'Open', tone: 'current' })} />
      }
      onRefresh={() => periods.refetch()}
    />
  )
}

/** The unsaved edit and the saved set it started from (the revision to send back). */
interface Draft { value: Entries; from: Entries }

function Editor({ period, personId, weekendDays, picker, onRefresh }: {
  period: Period; personId: string; weekendDays: number[]; picker: React.ReactNode; onRefresh: () => Promise<unknown>
}) {
  const t = useTheme()
  const qc = useQueryClient()
  const online = useOnline()
  const entries = useEntries(personId, period.id)
  const holidays = useHolidays(period.startDate, period.endDate)
  const profile = usePerson(personId)
  const save = useSaveEntries(personId, period.id)

  const [draft, setDraft] = useState<Draft | null>(null)
  /** The saved set from a 409: the draft is kept and the dates that differ are marked. */
  const [conflict, setConflict] = useState<Entries | null>(null)
  const [fullDays, setFullDays] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [sheetDate, setSheetDate] = useState<string | null>(null)
  /** Select mode (like the web's multi-select): null = off, otherwise the picked days. */
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [focused, setFocused] = useState(false)

  // Caps move as others save: re-check every 30 s while this tab is on show and leave can be entered,
  // paused while the day popup is open or a save is running so nothing shifts mid-tap.
  const canEnter = period.isEditable && !entries.data?.excluded && !(period.opensAt && new Date(period.opensAt) > new Date())
  const rules = useLeaveRules(period.id, personId, focused && canEnter && !sheetDate && !save.isPending)
  const refetchRules = rules.refetch
  const refetchEntries = entries.refetch
  useFocusEffect(useCallback(() => {
    setFocused(true)
    void refetchRules(); void refetchEntries()
    return () => setFocused(false)
  }, [refetchRules, refetchEntries]))
  const { refreshing, onRefresh: pull } = usePullRefresh(() => Promise.all([onRefresh(), rules.refetch(), entries.refetch()]))

  const base = draft?.from ?? entries.data
  const current = draft?.value ?? base
  const r = rules.data
  const today = todayIso()

  const holidaySet = useMemo(() => new Set((holidays.data ?? []).map(h => h.date)), [holidays.data])
  const holidayName = useMemo(() => new Map((holidays.data ?? []).map(h => [h.date, h.name])), [holidays.data])
  const peakSet = useMemo(() => new Set((r?.peaks ?? []).map(h => h.date)), [r])
  const kindOf = useCallback((d: string) => dayKind(d, holidaySet, peakSet, weekendDays), [holidaySet, peakSet, weekendDays])

  const confirmed = useMemo(() => {
    const out = new Map<string, string>()
    for (const c of entries.data?.confirmed ?? [])
      for (const d of eachDayOfInterval({ start: parseISO(c.startDate), end: parseISO(c.endDate) }).map(iso))
        if (d >= period.startDate && d <= period.endDate) out.set(d, c.reason)
    return out
  }, [entries.data, period.startDate, period.endDate])

  // Weekdays the admin blocked for this officer and clinic event days: greyed, not tappable.
  const blocked = useMemo(() => {
    const out = new Map<string, string>()
    const weekdays = profile.data?.blockedWeekdays ?? []
    for (const d of eachDayOfInterval({ start: parseISO(period.startDate), end: parseISO(period.endDate) }))
      if (weekdays.includes(getDay(d))) out.set(iso(d), profile.data?.blockedReason ?? 'Blocked')
    for (const c of profile.data?.clinicBlockedDays ?? [])
      if (c.date >= period.startDate && c.date <= period.endDate) out.set(c.date, c.reason ?? 'Clinic event')
    return out
  }, [profile.data, period.startDate, period.endDate])

  const opensLater = !!period.opensAt && new Date(period.opensAt) > new Date()
  const excluded = !!entries.data?.excluded
  const readOnly = !period.isEditable || excluded || opensLater
  const readOnlyText = excluded
    ? `You are not included in the rota for ${period.name}, so there is no leave to enter.`
    : opensLater
      ? `Leave for ${period.name} opens ${format(new Date(period.opensAt!), 'EEE d MMM, HH:mm')}.`
      : 'Your leave below is what was saved. The rota is being prepared; contact the admin if something is wrong.'

  const leaveDates = (current?.leave ?? []).map(l => l.date)
  // While selecting, picked days count as leave so the officer sees what the selection would use.
  const pickedNew = selected ? [...selected].filter(d => !leaveDates.includes(d)) : []
  const left = r ? remaining([...leaveDates, ...pickedNew], r, kindOf) : null
  const pickUse = r && pickedNew.length ? usage(pickedNew, r, kindOf) : null
  const changes = draft ? differing(draft.from, draft.value).length : 0
  const marked = useMemo(() => new Set([...(conflict && draft ? differing(draft.from, conflict) : []), ...fullDays]), [conflict, draft, fullDays])

  const edit = (fn: (e: Entries) => Entries) => {
    setDone(false)
    setError(null)
    setDraft(d => {
      const from = d?.from ?? entries.data
      return from ? { from, value: fn(d?.value ?? from) } : d
    })
  }

  const send = (d: Draft) => {
    setError(null)
    setFullDays([])
    const body: Entries = {
      leave: d.value.leave.map(l => ({ date: l.date, note: l.note })),
      preferred: d.value.preferred, excluded: false, revision: d.from.revision,
    }
    save.mutate(body, {
      onSuccess: () => {
        setDraft(null); setConflict(null); setDone(true)
        hapticSuccess()
        setTimeout(() => setDone(false), 3000)   // the green check is brief, then the bar goes away
      },
      onError: e => {
        const api = e instanceof ApiError ? e : null
        if (api?.status === 409 && api.code === 'stale' && api.data?.entries) setConflict(api.data.entries as Entries)
        else if (api?.code === 'day-full') {
          setFullDays((api.data?.dates as string[] | undefined) ?? [])
          setError(e.message)
        } else {
          setError(e.message)
          // Locked or past the deadline since the screen opened: refresh the periods so it goes read-only.
          if (api && (api.status === 409 || api.status === 403)) void qc.invalidateQueries({ queryKey: ['periods'] })
        }
      },
    })
  }
  const useMine = () => {
    if (!draft || !conflict) return
    const next = { ...draft, from: conflict }
    setDraft(next)
    setConflict(null)
    send(next)
  }
  const useSaved = () => { setDraft(null); setConflict(null); if (conflict) qc.setQueryData(['entries', personId, period.id], conflict) }

  const dayInfo = (date: string) => {
    const kind = kindOf(date)
    const cap = r ? dayCap(kind, r, date) : 0
    const others = r?.othersOff[date] ?? 0
    const state: DayState = current ? stateOf(current, date) : null
    const savedMine = !!base && stateOf(base, date) === 'leave'
    const full = !!r && !confirmed.has(date) && (isFull(cap, others, savedMine) || fullDays.includes(date))
    return { kind, state, full, left: spotsLeft(cap, others, state === 'leave') }
  }

  const toggle = (date: string, base = selected ?? new Set<string>()) => {
    const next = new Set(base)
    if (next.has(date)) next.delete(date); else next.add(date)
    setSelected(next)
  }
  const stopSelecting = () => setSelected(null)
  // A warning, not a block: Prefer and Clear don't use points, and Leave skips the days that don't fit.
  const pickFull = pickedNew.filter(d => dayInfo(d).full).length
  const pickNote = !left || !pickedNew.length ? null
    : left.points < 0 ? `Over by ${-left.points} ${left.points === -1 ? 'point' : 'points'} if marked as leave; Leave will skip the days that don't fit.`
      : left.weekdays < 0 ? `Over by ${-left.weekdays} ${left.weekdays === -1 ? 'weekday' : 'weekdays'} if marked as leave; Leave will skip the days that don't fit.`
        : pickFull ? `${pickFull} selected ${pickFull === 1 ? 'day is' : 'days are'} full; Leave will skip ${pickFull === 1 ? 'it' : 'them'}.`
          : null
  /** Apply one action to every selected day; leave skips days the rules forbid and says how many. */
  const applySelected = (state: DayState) => {
    if (!selected || !current || !r) return
    const { value, skipped } = applyMany(current, selected, state, r, kindOf, d => dayInfo(d).full)
    edit(() => value)
    stopSelecting()
    if (skipped.length) {
      setError(`${skipped.length} ${skipped.length === 1 ? 'day was' : 'days were'} skipped: ${skipped.map(d => format(parseISO(d), 'd MMM')).join(', ')} (full, or not enough points or weekdays).`)
      setFullDays(f => [...new Set([...f, ...skipped.filter(d => dayInfo(d).full)])])
    }
  }

  const sheetInfo = sheetDate ? dayInfo(sheetDate) : null
  const sheetReason = sheetDate && sheetInfo
    ? !r || !left
      ? 'Checking the limits...'
      : sheetInfo.state === 'leave'
        ? null
        : leaveBlockedReason(sheetInfo.kind, dayCost(sheetInfo.kind, r), sheetInfo.full, left)
    : null
  const sheetSubtitle = sheetDate && sheetInfo
    ? [holidayName.get(sheetDate) ?? KIND_LABEL[sheetInfo.kind],
      r ? (dayCost(sheetInfo.kind, r) ? `${dayCost(sheetInfo.kind, r)} points` : sheetInfo.kind === 'weekday' ? 'uses 1 weekday' : 'free') : ''].filter(Boolean).join(' · ')
    : ''

  const months = useMemo(() => eachMonthOfInterval({ start: parseISO(period.startDate), end: parseISO(period.endDate) }).map(first => {
    const cells: (string | null)[] = Array(getDay(first)).fill(null)
    for (let d = first; d <= endOfMonth(first); d = addDays(d, 1)) cells.push(iso(d))
    while (cells.length % 7) cells.push(null)
    return { key: iso(first), title: format(first, 'MMMM yyyy'), cells }
  }), [period.startDate, period.endDate])

  if (!entries.data && entries.error) return <ErrorState message={entries.error.message} onRetry={() => void entries.refetch()} />

  const dayLabel = (date: string, i: ReturnType<typeof dayInfo>) => {
    const what = confirmed.has(date) ? `confirmed leave, ${confirmed.get(date)}`
      : blocked.has(date) ? `not available, ${blocked.get(date)}`
        : i.state === 'leave' ? 'leave requested'
          : i.state === 'preferred' ? 'preferred on-call'
            : i.full ? 'full for leave, preferred on-call allowed'
              : r ? `${i.left} left for leave` : ''
    return `${format(parseISO(date), 'EEEE d MMMM')}${holidayName.has(date) ? `, ${holidayName.get(date)}` : ''}, ${what}${marked.has(date) ? ', differs from the saved version' : ''}`
  }

  const selecting = selected !== null
  const showBar = !readOnly && (selecting || changes > 0 || done || !!conflict || !!error)
  const num = (n: number | undefined) => (n === undefined ? '–' : String(n))

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.page, showBar && { paddingBottom: 120 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={t.brand} />}>
        {picker}

        {opensLater ? (
          // Not open yet: when it opens and closes, in the Home card's yellow, so the read-only calendar below makes sense.
          <View style={[styles.state, { backgroundColor: t.warnBg }]} accessibilityRole="summary">
            <View style={styles.stateHead}>
              <View style={[styles.stateIcon, { backgroundColor: t.card }]}>
                <Icon name={{ ios: 'clock', md: 'schedule' }} color={t.warnText} size={20} />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[ui.meta, { color: t.warnText, fontWeight: '600' }]}>Leave entry opens soon</Text>
                <Text style={[styles.stateTitle, { color: t.ink }]}>{format(new Date(period.opensAt!), 'EEE, d MMM, HH:mm')}</Text>
              </View>
              <View style={[styles.statePill, { backgroundColor: t.card }]}>
                <Text style={[styles.stateNum, { color: t.warnText }]}>{Math.max(0, differenceInCalendarDays(new Date(period.opensAt!), new Date())) || 'Today'}</Text>
                {differenceInCalendarDays(new Date(period.opensAt!), new Date()) > 0 ? <Text style={[styles.stateUnit, { color: t.warnText }]}>days to go</Text> : null}
              </View>
            </View>
            <Text style={[ui.meta, { color: t.text2 }]}>
              {period.leaveDeadline ? <>Closes <Text style={{ fontWeight: '600', color: t.ink }}>{format(parseISO(period.leaveDeadline), 'EEE, d MMM')}</Text> · </> : null}
              {"You'll get a notification when it opens. Your allowance and each day's places are below."}
            </Text>
          </View>
        ) : readOnly ? (
          <View style={[styles.state, { backgroundColor: excluded ? t.warnBg : t.leaveBg }]} accessibilityRole="alert">
            <View style={styles.stateHead}>
              <View style={[styles.stateIcon, { backgroundColor: t.card }]}>
                <Icon name={{ ios: 'lock', md: 'lock' }} color={excluded ? t.warnText : t.leaveText} size={20} />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[ui.meta, { color: excluded ? t.warnText : t.leaveText, fontWeight: '600' }]}>
                  {excluded ? 'Not in this rota' : 'Leave entry is closed'}
                </Text>
                <Text style={[ui.meta, { color: t.text2 }]}>{readOnlyText}</Text>
              </View>
            </View>
          </View>
        ) : null}

        {/* Points and weekdays left, live from the draft. */}
        <View style={[styles.summary, { backgroundColor: t.card, borderColor: t.line }]}>
          <Stat label="Points left" value={num(left?.points)} bad={!!left && left.points < 0} />
          <View style={[styles.statDivider, { backgroundColor: t.line }]} />
          <Stat label="Weekdays left" value={num(left?.weekdays)} bad={!!left && left.weekdays < 0} />
        </View>
        {pickUse ? (
          <Text style={[ui.meta, { color: t.text2, marginTop: -space.xs }]} accessibilityLiveRegion="polite">
            Counting the selected days as leave: {pickUse.points} {pickUse.points === 1 ? 'point' : 'points'}, {pickUse.weekdays} {pickUse.weekdays === 1 ? 'weekday' : 'weekdays'}.
          </Text>
        ) : null}

        <View style={styles.legendRow}>
          <View style={{ flex: 1 }}><Legend t={t} /></View>
          {!readOnly ? (
            <Pressable
              onPress={() => (selecting ? stopSelecting() : setSelected(new Set()))}
              accessibilityRole="button"
              accessibilityState={{ selected: selecting }}
              style={[styles.selectChip, selecting ? { backgroundColor: t.brand } : { backgroundColor: t.card, borderColor: t.line, borderWidth: StyleSheet.hairlineWidth }]}>
              <Icon name={{ ios: 'checkmark.circle', md: 'checklist' }} color={selecting ? t.onBrand : t.brand} size={16} />
              <Text style={[ui.meta, { color: selecting ? t.onBrand : t.brand, fontWeight: '600' }]}>{selecting ? 'Done' : 'Select days'}</Text>
            </Pressable>
          ) : null}
        </View>

        {entries.data ? months.map(m => (
          <View key={m.key} style={[styles.month, { backgroundColor: t.card, borderColor: t.line }]}>
            <Text style={[ui.h2, { color: t.ink }]}>{m.title}</Text>
            <View style={styles.grid}>
              {WEEKDAYS.map((w, i) => (
                <Text key={i} style={[styles.cell, ui.meta, styles.weekday, { color: i === 0 || i === 6 ? t.text2 : t.text3, fontWeight: i === 0 || i === 6 ? '700' : '500' }]}>{w}</Text>
              ))}
              {m.cells.map((date, idx) => {
                if (!date) return <View key={`b${idx}`} style={styles.cell} />
                if (date < period.startDate || date > period.endDate) {
                  return (
                    <View key={date} style={styles.cell}>
                      <View style={[styles.day, { borderColor: 'transparent' }]}>
                        <Text style={[styles.num, { color: t.text3, opacity: 0.35 }]}>{format(parseISO(date), 'd')}</Text>
                      </View>
                    </View>
                  )
                }
                const i = dayInfo(date)
                const isConfirmed = confirmed.has(date)
                const isBlocked = blocked.has(date)
                const tappable = !readOnly && !isConfirmed && !isBlocked
                const tile = isConfirmed
                  ? { bg: t.confirmedBg, border: t.confirmedBorder, text: t.confirmedText, tag: 'Leave' }
                  : i.state === 'leave' ? { bg: t.leaveBg, border: t.leaveBorder, text: t.leaveText, tag: 'Leave' }
                    : i.state === 'preferred' ? { bg: t.prefBg, border: t.prefBorder, text: t.prefText, tag: 'Prefer' }
                      : i.full ? { bg: t.surface, border: 'transparent', text: t.leaveText, tag: 'Full' }
                        : { bg: weekendDays.includes(getDay(parseISO(date))) ? t.surface : t.card, border: 'transparent', text: t.text3, tag: r && !isBlocked ? `${i.left} left` : '' }
                const flagged = marked.has(date)
                const picked = !!selected?.has(date)
                return (
                  <View key={date} style={styles.cell}>
                    <Pressable
                      disabled={!tappable}
                      onPress={() => (selecting ? toggle(date) : setSheetDate(date))}
                      onLongPress={() => { if (!selecting) { hapticSelect(); toggle(date) } }}
                      accessibilityRole={selecting ? 'checkbox' : 'button'}
                      accessibilityLabel={dayLabel(date, i)}
                      accessibilityHint={selecting ? undefined : 'Press and hold to select several days'}
                      accessibilityState={selecting ? { disabled: !tappable, checked: picked } : { disabled: !tappable }}
                      style={({ pressed }) => [
                        styles.day,
                        {
                          backgroundColor: tile.bg,
                          borderColor: picked ? t.brand : flagged ? t.warnText : date === today ? t.brand : tile.border,
                          opacity: isBlocked ? 0.4 : 1,
                          transform: [{ scale: pressed ? 0.94 : 1 }],
                        },
                      ]}>
                      {holidaySet.has(date) ? <View style={[styles.holidayDot, { backgroundColor: t.holidayText }]} /> : null}
                      {picked ? (
                        <View style={[styles.tick, { backgroundColor: t.brand, borderColor: t.card }]}>
                          <Icon name={{ ios: 'checkmark', md: 'check' }} color={t.onBrand} size={10} />
                        </View>
                      ) : null}
                      <Text style={[styles.num, { color: i.state || isConfirmed ? tile.text : t.ink, fontWeight: i.state || date === today ? '700' : '500' }]}>
                        {format(parseISO(date), 'd')}
                      </Text>
                      {tile.tag ? <Text style={[styles.tag, { color: tile.text, fontWeight: i.full || i.state || isConfirmed ? '700' : '500' }]} numberOfLines={1}>{tile.tag}</Text> : null}
                    </Pressable>
                  </View>
                )
              })}
            </View>
          </View>
        )) : <Text style={[ui.meta, styles.loading]}>Loading...</Text>}
        {!readOnly ? (
          <Text style={[ui.meta, { color: t.text3, textAlign: 'center' }]}>
            {selecting ? 'Tap days to select them, then choose an action below.' : 'Tap a day, or press and hold to select several.'}
          </Text>
        ) : null}

        {/* Separate from the calendar: leave requests go to the admin, not into this period's leave. */}
        <View style={styles.otherHead}>
          <View style={[styles.otherLine, { backgroundColor: t.line }]} />
          <Text style={[ui.label, { color: t.text2 }]}>Leave requests</Text>
          <View style={[styles.otherLine, { backgroundColor: t.line }]} />
        </View>
        <LeaveRequestsCard />
      </ScrollView>

      {showBar ? (
        <View style={[styles.bar, { backgroundColor: t.card, borderColor: t.line }]}>
          {selecting ? (
            <>
              <View style={styles.barRow}>
                <Text style={[ui.body, { color: t.ink, fontWeight: '600', flex: 1 }]} accessibilityLiveRegion="polite">
                  {selected.size === 0 ? 'Select days' : `${selected.size} ${selected.size === 1 ? 'day' : 'days'} selected`}
                </Text>
                <Pressable onPress={stopSelecting} hitSlop={10} accessibilityRole="button">
                  <Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>Cancel</Text>
                </Pressable>
              </View>
              {pickNote ? <Text style={[ui.meta, { color: t.warnText }]} accessibilityLiveRegion="polite">{pickNote}</Text> : null}
              <View style={styles.barRow}>
                <View style={{ flex: 1 }}><Button title="Leave" tone={{ bg: t.leaveBg, border: t.leaveBorder, text: t.leaveText }} onPress={() => applySelected('leave')} disabled={selected.size === 0 || !r} /></View>
                <View style={{ flex: 1 }}><Button title="Prefer" tone={{ bg: t.prefBg, border: t.prefBorder, text: t.prefText }} onPress={() => applySelected('preferred')} disabled={selected.size === 0} /></View>
                <View style={{ flex: 1 }}><Button title="Clear" tone={{ bg: 'transparent', border: t.ink, text: t.ink }} onPress={() => applySelected(null)} disabled={selected.size === 0} /></View>
              </View>
            </>
          ) : conflict ? (
            <>
              <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]} accessibilityRole="alert">Changed elsewhere</Text>
              <Text style={[ui.meta, { color: t.text2 }]}>
                The saved leave changed on another device. Days that differ are outlined.
              </Text>
              <View style={styles.barRow}>
                <View style={{ flex: 1 }}><Button title="Use the saved one" kind="quiet" onPress={useSaved} /></View>
                <View style={{ flex: 1 }}><Button title="Use mine" onPress={useMine} disabled={!online} /></View>
              </View>
            </>
          ) : done && changes === 0 ? (
            <View style={styles.barRow} accessibilityLiveRegion="polite">
              <View style={[styles.check, { backgroundColor: t.okBg }]}>
                <Icon name={{ ios: 'checkmark', md: 'check' }} color={t.okText} size={16} />
              </View>
              <Text style={[ui.body, { color: t.ink, fontWeight: '600', flex: 1 }]}>Leave saved for {period.name}</Text>
            </View>
          ) : (
            <>
              {error ? <Text style={[ui.meta, { color: t.error }]} accessibilityRole="alert">{error}</Text> : null}
              <View style={styles.barRow}>
                <Text style={[ui.body, { color: online ? t.ink : t.warnText, fontWeight: '600', flex: 1 }]}>
                  {online ? `${changes} ${changes === 1 ? 'change' : 'changes'}` : "You're offline, saving needs a connection"}
                </Text>
                <View style={{ minWidth: 110 }}>
                  <Button title="Save" busy={save.isPending} disabled={!online || changes === 0} onPress={() => draft && send(draft)} />
                </View>
              </View>
            </>
          )}
        </View>
      ) : null}

      <DaySheet
        date={sheetDate}
        subtitle={sheetSubtitle}
        state={sheetInfo?.state ?? null}
        leaveReason={sheetReason}
        onPick={s => sheetDate && edit(e => setDay(e, sheetDate, s))}
        onClose={() => { setSheetDate(null); if (canEnter) void rules.refetch() }}
      />
    </View>
  )
}

function Stat({ label, value, bad }: { label: string; value: string; bad: boolean }) {
  const t = useTheme()
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[styles.statValue, { color: bad ? t.error : t.ink }]}>{value}</Text>
      <Text style={[ui.meta, { color: t.text2 }]}>{label}</Text>
    </View>
  )
}

function Legend({ t }: { t: Theme }) {
  const item = (swatch: object, label: string) => (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, swatch]} />
      <Text style={[ui.meta, { color: t.text2 }]}>{label}</Text>
    </View>
  )
  return (
    <View style={styles.legend}>
      {item({ backgroundColor: t.leaveBg, borderWidth: 1, borderColor: t.leaveBorder }, 'Leave')}
      {item({ backgroundColor: t.prefBg, borderWidth: 1, borderColor: t.prefBorder }, 'Prefer on-call')}
      {item({ backgroundColor: t.confirmedBg, borderWidth: 1, borderColor: t.confirmedBorder }, 'Confirmed')}
      {item({ borderWidth: 2, borderColor: t.brand }, 'Today')}
    </View>
  )
}

const styles = StyleSheet.create({
  otherHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.lg },
  otherLine: { flex: 1, height: StyleSheet.hairlineWidth },
  page: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.md, paddingBottom: space.xl },
  loading: { padding: space.page },
  state: { borderRadius: radius.card, padding: space.md, gap: space.sm + 4 },
  stateHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  stateIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stateTitle: { fontSize: 17, fontWeight: '700', lineHeight: 22 },
  statePill: { borderRadius: 12, paddingHorizontal: space.sm + 2, paddingVertical: space.xs, alignItems: 'center', minWidth: 56 },
  stateNum: { fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'], lineHeight: 22 },
  stateUnit: { fontSize: 10, fontWeight: '600' },
  summary: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, paddingVertical: space.md, paddingHorizontal: space.md, gap: space.md },
  stat: { flex: 1, gap: 2 },
  statValue: { fontSize: 34, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  selectChip: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 40, borderRadius: radius.pill, paddingHorizontal: space.sm + 4 },
  tick: { position: 'absolute', top: -4, right: -4, width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  swatch: { width: 14, height: 14, borderRadius: 5 },
  month: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.md, gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, padding: 2.5 },
  weekday: { textAlign: 'center', paddingBottom: space.xs },
  day: { aspectRatio: 0.84, minHeight: 48, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center', gap: 2 },
  num: { textAlign: 'center', fontSize: 15, fontVariant: ['tabular-nums'] },
  tag: { fontSize: 10, letterSpacing: 0.2 },
  holidayDot: { position: 'absolute', top: 4, right: 4, width: 5, height: 5, borderRadius: 2.5 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: StyleSheet.hairlineWidth, padding: space.md, gap: space.sm },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  check: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
})
