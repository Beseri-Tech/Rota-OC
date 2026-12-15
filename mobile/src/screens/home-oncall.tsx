import { addDays, format } from 'date-fns'
import { Linking, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native'

import { useTimetable } from '@/api/queries'
import type { Duty, IsoDate, ShiftSlot, TimetableCell } from '@/api/types'
import { Avatar, Icon } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'
import { nextOnCall, onCallNow } from '@/utils/on-call-now'
import { telUrl } from '@/utils/phone'

/** Each rota's header colour, light and dark (the web's Home cards use the same light set). */
const TONES = {
  primary: { light: ['#cffafe', '#155e75'], dark: ['#164e63', '#cffafe'] },
  second: { light: ['#e0e7ff', '#3730a3'], dark: ['#312e81', '#e0e7ff'] },
  dsa: { light: ['#f3e8ff', '#6b21a8'], dark: ['#3b0764', '#f3e8ff'] },
  daycall: { light: ['#dbeafe', '#1e40af'], dark: ['#1e3a8a', '#dbeafe'] },
  specialist: { light: ['#ffedd5', '#9a3412'], dark: ['#431407', '#ffedd5'] },
} as const
type Tone = keyof typeof TONES

const ROTAS: { duty: Duty; title: string; help: string; tone: Tone }[] = [
  { duty: 'Primary', title: 'First caller', help: 'ED, from the clinics', tone: 'primary' },
  { duty: 'Second', title: 'Second caller', help: 'Ward and OT, OMFS or Paeds', tone: 'second' },
  { duty: 'Dsa', title: 'DSA on call', help: 'Helps the first caller', tone: 'dsa' },
]
const SHORT: Partial<Record<ShiftSlot, string>> = { DayCallOmfs: 'OMFS', DayCallPaeds: 'Paeds', SpecialistOmfs: 'OMFS', SpecialistPaeds: 'Paeds' }
const iso = (d: Date) => format(d, 'yyyy-MM-dd')

/**
 * Who is on call on every rota, as on the web's Home. On-call runs 17:00 to 08:00 on working days and 08:00 to 08:00 on
 * weekends and public holidays (before 08:00 it is still yesterday's); day call 08:00 to 17:00 on working days;
 * specialists around the clock with an 08:00 handover.
 */
export function OnCallCards({ myId }: { myId: string | null }) {
  const t = useTheme()
  // ponytail: worked out on render (focus, refresh), not on a timer, like the rest of Home.
  const now = new Date()
  const today = iso(now)
  const yesterday = iso(addDays(now, -1))
  const tomorrow = iso(addDays(now, 1))
  const months = [...new Set([yesterday, today, tomorrow].map(d => d.slice(0, 7)))]
  const timetable = useTimetable(months)
  const days = new Map((timetable.data ?? []).flatMap(m => m.days).map(d => [d.date, d]))
  const published = new Set((timetable.data ?? []).flatMap(m => m.duties).filter(d => d.periods.length > 0).map(d => d.duty))
  const cell = (date: IsoDate, duty: Duty, slot: ShiftSlot = 'OnCall') => days.get(date)?.cells.find(c => c.duty === duty && c.slot === slot)
  const pair = (date: IsoDate, duty: Duty, slots: ShiftSlot[]) => slots.map(s => cell(date, duty, s)).filter((c): c is TimetableCell => !!c)

  const hour = now.getHours()
  const dayOf = (d: IsoDate) => days.get(d)
  const cover = onCallNow(now, today, yesterday, dayOf)
  const next = nextOnCall(cover, today, tomorrow, dayOf)

  // Day call: today's pair, or after 17:00 the next day's.
  const dayCallDate = hour >= 17 ? tomorrow : today
  const dayCall = pair(dayCallDate, 'Second', ['DayCallOmfs', 'DayCallPaeds'])
  const dayCallDay = days.get(dayCallDate)
  const when = dayCallDate === today ? 'today' : 'tomorrow'
  const noDayCall = !dayCall.length && dayCallDay
    ? `No day call ${when}${dayCallDay.holidayName ? ` (${dayCallDay.holidayName})` : dayCallDay.isWeekendHoliday ? ' (weekend)' : ''}`
    : null
  const specialists = pair(hour < 8 ? yesterday : today, 'Specialist', ['SpecialistOmfs', 'SpecialistPaeds'])
  const empty = (duty: Duty) => (timetable.isLoading ? 'Loading…' : published.has(duty) ? 'No one assigned' : 'No published rota this month')

  return (
    <View style={{ gap: space.sm }}>
      {ROTAS.map(r => {
        const current = cell(cover.date, r.duty)
        const after = next ? cell(next.date, r.duty) : undefined
        return (
          <RotaCard key={r.duty} tone={r.tone} title={r.title} help={r.help} hours={current ? cover.hours : null} live={cover.status === 'now'}
            people={current ? [{ cell: current }] : []} empty={empty(r.duty)} myId={myId}
            next={after && next ? `${after.name ?? 'No one assigned'}, ${next.hours.toLowerCase()}` : null} />
        )
      })}
      <RotaCard tone="daycall" title="Day call" help="Second caller, OMFS and Paeds" hours={null} live={false}
        people={dayCall.map(c => ({ cell: c, label: SHORT[c.slot] }))} empty={noDayCall ?? empty('Second')} myId={myId} next={null} />
      <RotaCard tone="specialist" title="Specialist on call" help="OMFS and Paeds" hours={null} live={false}
        people={specialists.map(c => ({ cell: c, label: SHORT[c.slot] }))} empty={empty('Specialist')} myId={myId} next={null} />
      {timetable.error ? <Text style={[styles.meta, { color: t.error }]}>{'Couldn\'t load who is on call.'}</Text> : null}
    </View>
  )
}

function RotaCard({ tone, title, help, hours, live, people, empty, next, myId }: {
  tone: Tone; title: string; help: string; hours: string | null; live: boolean
  people: { cell: TimetableCell; label?: string }[]; empty: string; next: string | null; myId: string | null
}) {
  const t = useTheme()
  const [bg, fg] = TONES[tone][useColorScheme() === 'dark' ? 'dark' : 'light']
  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.line }]}>
      <View style={[styles.head, { backgroundColor: bg }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.title, { color: fg }]} accessibilityRole="header">{title}</Text>
          <Text style={[styles.meta, { color: fg, opacity: 0.8 }]} numberOfLines={1}>{help}</Text>
        </View>
        {hours ? (
          <View style={[styles.pill, { backgroundColor: t.card }]}>
            {live ? <View style={[styles.dot, { backgroundColor: t.okText }]} /> : null}
            <Text style={[styles.pillText, { color: t.text2 }]}>{hours}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.body}>
        {people.length ? people.map(p => <Person key={p.cell.slot} cell={p.cell} label={p.label} mine={!!myId && p.cell.personId === myId} />)
          : <Text style={[styles.meta, { color: t.text3, paddingVertical: space.xs }]}>{empty}</Text>}
      </View>
      {next ? (
        <View style={[styles.next, { borderTopColor: t.line }]}>
          <View style={[styles.nextBadge, { backgroundColor: t.surface }]}><Text style={[styles.nextBadgeText, { color: t.text2 }]}>NEXT</Text></View>
          <Text style={[styles.meta, { color: t.text2, flex: 1 }]} numberOfLines={1}>{next}</Text>
        </View>
      ) : null}
    </View>
  )
}

function Person({ cell, label, mine }: { cell: TimetableCell; label?: string; mine: boolean }) {
  const t = useTheme()
  const name = cell.name ?? 'No one assigned'
  return (
    <View style={styles.person}>
      <Avatar name={name} mine={mine} size={36} />
      <View style={{ flex: 1, minWidth: 0 }}>
        {label ? <Text style={[styles.label, { color: t.text3 }]}>{label}</Text> : null}
        <Text style={[styles.name, { color: mine ? t.shiftText : t.ink }]} numberOfLines={1}>{mine ? 'You' : name}</Text>
      </View>
      {cell.phone && !mine ? (
        <Pressable onPress={() => void Linking.openURL(telUrl(cell.phone!))} accessibilityRole="button" accessibilityLabel={`Call ${name}`}
          hitSlop={8} style={({ pressed }) => [styles.call, { backgroundColor: t.brandSoft, opacity: pressed ? 0.7 : 1 }]}>
          <Icon name={{ ios: 'phone', md: 'call' }} color={t.brand} size={18} />
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm + 2 },
  title: { fontSize: 15, fontWeight: '700' },
  meta: { fontSize: 12.5, fontWeight: '500' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 3 },
  pillText: { fontSize: 11.5, fontWeight: '600' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  body: { paddingHorizontal: space.md, paddingVertical: space.sm + 2, gap: space.sm },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  label: { fontSize: 11, fontWeight: '600' },
  name: { fontSize: 15.5, fontWeight: '600', lineHeight: 20 },
  call: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  next: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginHorizontal: space.md, paddingVertical: space.sm + 2, borderTopWidth: StyleSheet.hairlineWidth },
  nextBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  nextBadgeText: { fontSize: 9.5, fontWeight: '700', letterSpacing: 0.6 },
})
