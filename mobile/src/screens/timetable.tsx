import { addMonths, format, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native'

import { useMe, useTimetable } from '@/api/queries'
import type { Duty, ShiftSlot, TimetableCell, TimetableDay } from '@/api/types'
import { Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
import { SLOT_ROLE, useRotaTone } from '@/screens/home-oncall'
import { radius, space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'
import { usePullRefresh } from '@/utils/pull-refresh'

/** The day's lines, in the department timetable's order (as the web's Timetable columns). */
const LINES: { duty: Duty; slot: ShiftSlot; label: string }[] = [
  { duty: 'Primary', slot: 'OnCall', label: 'First caller' },
  { duty: 'Second', slot: 'OnCall', label: 'Second caller' },
  { duty: 'Second', slot: 'DayCallOmfs', label: SLOT_ROLE.Second.DayCallOmfs! },
  { duty: 'Second', slot: 'DayCallPaeds', label: SLOT_ROLE.Second.DayCallPaeds! },
  { duty: 'Dsa', slot: 'OnCall', label: 'DSA' },
  { duty: 'Specialist', slot: 'SpecialistOmfs', label: SLOT_ROLE.Specialist.SpecialistOmfs! },
  { duty: 'Specialist', slot: 'SpecialistPaeds', label: SLOT_ROLE.Specialist.SpecialistPaeds! },
]

/** Every rota's published shifts for a month, a card per day; today first on screen, your own shifts marked. */
export function Timetable() {
  const t = useTheme()
  const today = todayIso()
  const [month, setMonth] = useState(today.slice(0, 7))
  const tt = useTimetable([month])
  const myId = useMe().data?.personId ?? null
  const { refreshing, onRefresh } = usePullRefresh(() => tt.refetch())
  const data = tt.data?.[0]
  // Rotas with something published this month; the others' lines are left out.
  const published = new Set((data?.duties ?? []).filter(d => d.periods.length).map(d => d.duty))
  const lines = LINES.filter(l => published.has(l.duty))

  // Open on today's card in the current month.
  const scroll = useRef<ScrollViewInstance>(null)
  const scrolled = useRef(false)
  const move = (n: number) => { scrolled.current = true; setMonth(format(addMonths(parseISO(`${month}-01`), n), 'yyyy-MM')) }

  if (!data && tt.error) return <ErrorState message={tt.error.message} onRetry={onRefresh} />

  return (
    <ScrollView
      ref={scroll}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.brand} />}>
      <View style={[styles.months, { backgroundColor: t.card, borderColor: t.line }]}>
        <Pressable onPress={() => move(-1)} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={8} style={styles.arrow}>
          <Icon name={{ ios: 'chevron.left', md: 'chevron_left' }} color={t.brand} size={20} />
        </Pressable>
        <Text style={[ui.body, { color: t.ink, fontWeight: '700', flex: 1, textAlign: 'center' }]} accessibilityRole="header">
          {format(parseISO(`${month}-01`), 'MMMM yyyy')}
        </Text>
        <Pressable onPress={() => move(1)} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={8} style={styles.arrow}>
          <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.brand} size={20} />
        </Pressable>
      </View>
      {month !== today.slice(0, 7) ? (
        <Pressable onPress={() => { scrolled.current = false; setMonth(today.slice(0, 7)) }} accessibilityRole="button" style={styles.thisMonth}>
          <Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>Back to this month</Text>
        </Pressable>
      ) : null}

      {!data ? <Text style={[ui.meta, { color: t.text3, textAlign: 'center' }]}>Loading…</Text>
        : !lines.length ? <Empty title="Nothing published this month" hint="Rotas appear here once they are published." />
        : data.days.map(d => (
          <View key={d.date} onLayout={e => {
            if (d.date === today && !scrolled.current) { scrolled.current = true; scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - space.md), animated: false }) }
          }}>
            <DayCard day={d} lines={lines} today={d.date === today} myId={myId} />
          </View>
        ))}
    </ScrollView>
  )
}

function DayCard({ day, lines, today, myId }: { day: TimetableDay; lines: typeof LINES; today: boolean; myId: string | null }) {
  const t = useTheme()
  // Day call only runs on working days: no line for it on weekends and public holidays.
  const shown = lines.filter(l => !(day.isWeekendHoliday && l.slot.startsWith('DayCall')))
  const chip = day.holidayName ?? (day.isWeekendHoliday ? 'Weekend' : null)
  return (
    <View style={[styles.day, { backgroundColor: t.card, borderColor: today ? t.brand : t.line, borderWidth: today ? 2 : StyleSheet.hairlineWidth }]}>
      <View style={styles.dayHead}>
        <Text style={[ui.body, { color: t.ink, fontWeight: '700', flex: 1 }]}>{format(parseISO(day.date), 'EEE, d MMM')}</Text>
        {today ? <View style={[styles.chip, { backgroundColor: t.brand }]}><Text style={[styles.chipText, { color: t.onBrand }]}>Today</Text></View> : null}
        {chip ? (
          <View style={[styles.chip, { backgroundColor: day.holidayName ? t.okBg : t.surface }]}>
            <Text style={[styles.chipText, { color: day.holidayName ? t.okText : t.text2 }]} numberOfLines={1}>{chip}</Text>
          </View>
        ) : null}
      </View>
      {shown.map(l => (
        <Line key={l.duty + l.slot} line={l} date={day.date} cell={day.cells.find(c => c.duty === l.duty && c.slot === l.slot)} myId={myId} />
      ))}
    </View>
  )
}

function Line({ line, date, cell, myId }: { line: (typeof LINES)[number]; date: string; cell: TimetableCell | undefined; myId: string | null }) {
  const t = useTheme()
  const router = useRouter()
  const tone = useRotaTone(line.duty, line.slot)
  const mine = !!myId && cell?.personId === myId
  const name = cell?.name
  return (
    <Pressable
      disabled={!name}
      onPress={() => router.push({ pathname: '/day/[date]', params: { date, duty: line.duty, slot: line.slot } })}
      accessibilityRole="button" accessibilityLabel={`${line.label}: ${mine ? 'You' : name ?? 'No one assigned'}`}
      accessibilityHint={name ? 'Shows the officer, with call and WhatsApp' : undefined}
      style={({ pressed }) => [styles.line, { borderTopColor: t.line }, pressed && { backgroundColor: t.surface }]}>
      <View style={[styles.dot, { backgroundColor: tone.fg }]} />
      <Text style={[styles.label, { color: tone.fg }]} numberOfLines={1}>{line.label}</Text>
      <View style={[styles.name, mine && { backgroundColor: t.shiftBg }]}>
        <Text style={[ui.meta, { color: name ? (mine ? t.shiftText : t.ink) : t.text3, fontWeight: name ? '600' : '400', textAlign: 'right' }]} numberOfLines={2}>
          {mine ? 'You' : name ?? '–'}
        </Text>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  page: { padding: space.page, paddingTop: space.sm, gap: space.sm + 2, paddingBottom: space.xl },
  months: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.control, borderWidth: StyleSheet.hairlineWidth, padding: space.xs },
  arrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  thisMonth: { alignSelf: 'center', paddingVertical: space.xs },
  day: { borderRadius: radius.card, overflow: 'hidden' },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm + 2 },
  chip: { borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2, maxWidth: 150 },
  chipText: { fontSize: 11.5, fontWeight: '600' },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm + 1, borderTopWidth: StyleSheet.hairlineWidth },
  dot: { width: 8, height: 8, borderRadius: 4 },
  label: { width: 128, fontSize: 12.5, fontWeight: '600' },
  name: { flex: 1, alignItems: 'flex-end', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
})
