import { addDays, addMonths, endOfMonth, format, getDay, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useMe, useTimetable } from '@/api/queries'
import type { Duty, ShiftSlot, TimetableCell, TimetableDay } from '@/api/types'
import { Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
import { SLOT_ROLE, useRotaTone } from '@/screens/home-oncall'
import { radius, space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'
import { usePullRefresh } from '@/utils/pull-refresh'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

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

/** A month calendar of every rota's shifts (published, or in review); tap a date to see who is on it. Opens on today. */
export function Timetable() {
  const t = useTheme()
  const today = todayIso()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [selected, setSelected] = useState(today)
  const tt = useTimetable([month])
  const myId = useMe().data?.personId ?? null
  const { refreshing, onRefresh } = usePullRefresh(() => tt.refetch())
  const data = tt.data?.[0]
  // Rotas with something published this month; the others' lines are left out.
  const published = new Set((data?.duties ?? []).filter(d => d.periods.length).map(d => d.duty))
  const lines = LINES.filter(l => published.has(l.duty))
  const byDate = new Map((data?.days ?? []).map(d => [d.date, d]))
  const day = byDate.get(selected)

  // Sunday-first grid; another month opens on its 1st (today when back on this month).
  const first = parseISO(`${month}-01`)
  const cells: (string | null)[] = Array(getDay(first)).fill(null)
  for (let d = first; d <= endOfMonth(first); d = addDays(d, 1)) cells.push(format(d, 'yyyy-MM-dd'))
  while (cells.length % 7) cells.push(null)
  const go = (m: string) => { setMonth(m); setSelected(m === today.slice(0, 7) ? today : `${m}-01`) }
  const move = (n: number) => go(format(addMonths(first, n), 'yyyy-MM'))

  if (!data && tt.error) return <ErrorState message={tt.error.message} onRetry={onRefresh} />

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.brand} />}>
      <View style={[styles.month, { backgroundColor: t.card, borderColor: t.line }]}>
        <View style={styles.monthHead}>
          <Text style={[ui.h2, { color: t.ink, flex: 1, paddingLeft: space.xs }]} accessibilityRole="header">{format(first, 'MMMM yyyy')}</Text>
          {/* Always takes its room, hidden on today, so the header never shifts. */}
          <Pressable onPress={() => go(today.slice(0, 7))} disabled={selected === today} accessibilityRole="button"
            accessibilityElementsHidden={selected === today} importantForAccessibility={selected === today ? 'no-hide-descendants' : 'auto'}
            hitSlop={6} style={[styles.todayButton, { borderColor: t.brand, opacity: selected === today ? 0 : 1 }]}>
            <Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>Today</Text>
          </Pressable>
          <Pressable onPress={() => move(-1)} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={8} style={styles.arrow}>
            <Icon name={{ ios: 'chevron.left', md: 'chevron_left' }} color={t.brand} size={20} />
          </Pressable>
          <Pressable onPress={() => move(1)} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={8} style={styles.arrow}>
            <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.brand} size={20} />
          </Pressable>
        </View>
        <View style={styles.grid}>
          {WEEKDAYS.map((w, i) => (
            <Text key={i} style={[styles.cell, ui.meta, styles.weekday, { color: i === 0 || i === 6 ? t.text2 : t.text3 }]}>{w}</Text>
          ))}
          {cells.map((date, i) => {
            if (!date) return <View key={`b${i}`} style={styles.cell} />
            const d = byDate.get(date)
            const isSel = date === selected
            const isToday = date === today
            const mine = !!myId && !!d?.cells.some(c => c.personId === myId)
            const holiday = !!d?.holidayName
            return (
              <View key={date} style={styles.cell}>
                <Pressable
                  onPress={() => setSelected(date)}
                  accessibilityRole="button" accessibilityState={{ selected: isSel }}
                  accessibilityLabel={`${format(parseISO(date), 'EEEE d MMMM')}${mine ? ', you are on' : ''}${d?.holidayName ? `, ${d.holidayName}` : ''}`}
                  style={({ pressed }) => [styles.date, {
                    backgroundColor: isSel ? t.brand : d?.isWeekendHoliday ? t.surface : 'transparent',
                    borderColor: isToday && !isSel ? t.brand : 'transparent',
                    transform: [{ scale: pressed ? 0.94 : 1 }],
                  }]}>
                  <Text style={[styles.num, { color: isSel ? t.onBrand : holiday ? t.holidayText : t.ink, fontWeight: isSel || isToday ? '700' : '500' }]}>
                    {format(parseISO(date), 'd')}
                  </Text>
                  {/* Your shift that day (any rota): a dot under the number. */}
                  <View style={[styles.mark, { backgroundColor: mine ? (isSel ? t.onBrand : t.brand) : 'transparent' }]} />
                </Pressable>
              </View>
            )
          })}
        </View>
      </View>

      {!data ? <Text style={[ui.meta, { color: t.text3, textAlign: 'center' }]}>Loading…</Text>
        : !lines.length ? <Empty title="Nothing published this month" hint="Rotas appear here once they are published." />
        : day ? <DayCard day={day} lines={lines} today={day.date === today} myId={myId} /> : null}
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
        {cell?.inReview ? <Text style={[ui.meta, { color: t.text3, textAlign: 'right', fontSize: 11 }]}>In review</Text> : null}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  page: { padding: space.page, paddingTop: space.sm, gap: space.sm + 2, paddingBottom: space.xl },
  // The month card, as the Rota tab's calendar.
  month: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.md, paddingTop: space.sm, gap: space.sm },
  monthHead: { flexDirection: 'row', alignItems: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, padding: 2.5 },
  weekday: { textAlign: 'center', paddingBottom: space.xs },
  date: { height: 44, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center', gap: 3 },
  num: { textAlign: 'center', fontSize: 15, fontVariant: ['tabular-nums'] },
  mark: { width: 5, height: 5, borderRadius: 2.5 },
  arrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  todayButton: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 3, marginRight: space.xs },
  day: { borderRadius: radius.card, overflow: 'hidden' },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm + 2 },
  chip: { borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2, maxWidth: 150 },
  chipText: { fontSize: 11.5, fontWeight: '600' },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm + 1, borderTopWidth: StyleSheet.hairlineWidth },
  dot: { width: 8, height: 8, borderRadius: 4 },
  label: { width: 128, fontSize: 12.5, fontWeight: '600' },
  name: { flex: 1, alignItems: 'flex-end', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
})
