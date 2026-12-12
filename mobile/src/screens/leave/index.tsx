import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { addDays, eachDayOfInterval, eachMonthOfInterval, endOfMonth, format, getDay, parseISO } from 'date-fns'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { ApiError } from '@/api/client'
import { useEntries, useHolidays, useLeaveRules, useMe, usePeriods, usePerson, useSaveEntries } from '@/api/queries'
import type { Entries, Period } from '@/api/types'
import { PeriodPicker } from '@/components/period-picker'
import { Button, Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

import { DaySheet } from './day-sheet'
import { dayCap, dayCost, dayKind, differing, isFull, leaveBlockedReason, remaining, setDay, spotsLeft, stateOf, type DayKind, type DayState } from './rules'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const KIND_LABEL: Record<DayKind, string> = { weekday: 'Weekday', weekend: 'Weekend', holiday: 'Public holiday', peak: 'Peak day' }

/** Offline = TanStack's online manager (fed by NetInfo in api/cache.ts). */
const useOnline = () => useSyncExternalStore(cb => onlineManager.subscribe(cb), () => onlineManager.isOnline())

export function MyLeave() {
  const me = useMe()
  const periods = usePeriods()
  // Periods open for leave; one that is open but past its deadline still shows, read-only.
  const open = useMemo(
    () => (periods.data ?? []).filter(p => p.status === 'Open').sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [periods.data],
  )
  const [chosen, setChosen] = useState<string | null>(null)
  const period = open.find(p => p.id === chosen) ?? open[0]
  const personId = me.data?.personId

  if (!periods.data && periods.error) return <ErrorState message={periods.error.message} onRetry={() => void periods.refetch()} />
  if (!periods.data || !me.data) return <Text style={[ui.meta, styles.loading]}>Loading...</Text>
  if (!personId) return <Empty title="No officer profile" hint="Leave is entered by officers." />
  if (!period) return <Empty title="No period is open for leave" hint="You can enter leave here once the admin opens the next period." />

  return (
    <Editor
      key={period.id}
      period={period}
      personId={personId}
      weekendDays={me.data.facility?.weekendDays ?? [0, 6]}
      picker={
        <PeriodPicker
          periods={open} current={period} onPick={setChosen} label="Leave period"
          status={p => (p.leaveDeadline ? `Until ${format(parseISO(p.leaveDeadline), 'd MMM')}` : 'Open')} />
      }
      onRefresh={() => void periods.refetch()}
    />
  )
}

/** The unsaved edit and the saved set it started from (the revision to send back). */
interface Draft { value: Entries; from: Entries }

function Editor({ period, personId, weekendDays, picker, onRefresh }: {
  period: Period; personId: string; weekendDays: number[]; picker: React.ReactNode; onRefresh: () => void
}) {
  const t = useTheme()
  const qc = useQueryClient()
  const online = useOnline()
  const entries = useEntries(personId, period.id)
  const rules = useLeaveRules(period.id, personId)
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

  // Caps move as others save: refresh on open and whenever the tab is focused.
  const refetchRules = rules.refetch
  const refetchEntries = entries.refetch
  useFocusEffect(useCallback(() => { void refetchRules(); void refetchEntries() }, [refetchRules, refetchEntries]))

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
      : 'Leave for this period can no longer be changed (the deadline has passed or it is locked). Contact the admin if something is wrong.'

  const leaveDates = (current?.leave ?? []).map(l => l.date)
  const left = r ? remaining(leaveDates, r, kindOf) : null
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
      onSuccess: () => { setDraft(null); setConflict(null); setDone(true) },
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

  const refreshing = rules.isRefetching || entries.isRefetching
  const showBar = !readOnly && (changes > 0 || done || !!conflict || !!error)
  const num = (n: number | undefined) => (n === undefined ? '–' : String(n))

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.page, showBar && { paddingBottom: 120 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { onRefresh(); void rules.refetch(); void entries.refetch() }} tintColor={t.brand} />}>
        {picker}

        {readOnly ? (
          <View style={[styles.banner, { backgroundColor: t.warnBg }]} accessibilityRole="alert">
            <Icon name={{ ios: 'lock', md: 'lock' }} color={t.warnText} size={18} />
            <Text style={[ui.meta, { color: t.warnText, flex: 1 }]}>{readOnlyText}</Text>
          </View>
        ) : null}

        {/* Points and weekdays left, live from the draft. */}
        <View style={[styles.summary, { backgroundColor: t.card, borderColor: t.line }]}>
          <Stat label="Points left" value={num(left?.points)} bad={!!left && left.points < 0} />
          <View style={[styles.statDivider, { backgroundColor: t.line }]} />
          <Stat label="Weekdays left" value={num(left?.weekdays)} bad={!!left && left.weekdays < 0} />
        </View>

        <Pressable
          onPress={() => router.push('/(tabs)/(more)/leave-requests')}
          accessibilityRole="link"
          style={[styles.banner, { backgroundColor: t.card, borderWidth: StyleSheet.hairlineWidth, borderColor: t.line }]}>
          <Icon name={{ ios: 'doc.text', md: 'description' }} color={t.brand} size={18} />
          <Text style={[ui.body, { color: t.ink, flex: 1 }]}>Leave requests (trip, CR, relief)</Text>
          <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />
        </Pressable>

        <Legend t={t} />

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
                return (
                  <View key={date} style={styles.cell}>
                    <Pressable
                      disabled={!tappable}
                      onPress={() => setSheetDate(date)}
                      accessibilityRole="button"
                      accessibilityLabel={dayLabel(date, i)}
                      accessibilityState={{ disabled: !tappable }}
                      style={({ pressed }) => [
                        styles.day,
                        {
                          backgroundColor: tile.bg,
                          borderColor: flagged ? t.warnText : date === today ? t.brand : tile.border,
                          opacity: isBlocked ? 0.4 : 1,
                          transform: [{ scale: pressed ? 0.94 : 1 }],
                        },
                      ]}>
                      {holidaySet.has(date) ? <View style={[styles.holidayDot, { backgroundColor: t.holidayText }]} /> : null}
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
        {!readOnly ? <Text style={[ui.meta, { color: t.text3, textAlign: 'center' }]}>Tap a day to request leave or prefer on-call.</Text> : null}
      </ScrollView>

      {showBar ? (
        <View style={[styles.bar, { backgroundColor: t.card, borderColor: t.line }]}>
          {conflict ? (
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
        onClose={() => setSheetDate(null)}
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
  page: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.md, paddingBottom: space.xl },
  loading: { padding: space.page },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.card, padding: space.md },
  summary: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, paddingVertical: space.md, paddingHorizontal: space.md, gap: space.md },
  stat: { flex: 1, gap: 2 },
  statValue: { fontSize: 34, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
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
