import { addDays, format } from 'date-fns'
import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native'

import { useTimetable } from '@/api/queries'
import type { Duty, IsoDate, ShiftSlot, TimetableCell } from '@/api/types'
import { Avatar, Icon } from '@/components/ui'
import { useTheme } from '@/theme'
import { nextOnCall, onCallNow } from '@/utils/on-call-now'

/** A rota slot's name, for these cards and the day sheet. */
export const SLOT_ROLE: Record<Duty, Partial<Record<ShiftSlot, string>>> = {
  Primary: { OnCall: 'First caller' },
  Second: { OnCall: 'Second caller', DayCallOmfs: 'Day call · OMFS', DayCallPaeds: 'Day call · Paeds' },
  Dsa: { OnCall: 'DSA on call' },
  Specialist: { SpecialistOmfs: 'Specialist · OMFS', SpecialistPaeds: 'Specialist · Paeds' },
}

/** Each rota's colour, as the web's --rota-* (light), with the deep shade as background in dark mode. */
const ROTA_TONE: Record<Duty, { title: string; light: [string, string]; dark: [string, string] }> = {
  Primary: { title: 'First caller', light: ['#ccfbf1', '#115e59'], dark: ['#134e4a', '#ccfbf1'] },
  Second: { title: 'Second caller', light: ['#dbeafe', '#1e40af'], dark: ['#1e3a8a', '#dbeafe'] },
  Dsa: { title: 'DSA on call', light: ['#e2e8f0', '#334155'], dark: ['#334155', '#e2e8f0'] },
  Specialist: { title: 'Specialist on call', light: ['#ffedd5', '#9a3412'], dark: ['#431407', '#ffedd5'] },
}

/**
 * A Home on-call card's tint (the whole card in the rota's pale colour): background, text, hairlines and pressed
 * wash in the rota's own colour, and a light avatar disc.
 */
export function useRotaTone(duty: Duty) {
  const dark = useColorScheme() === 'dark'
  const tone = ROTA_TONE[duty]
  const [bg, fg] = tone[dark ? 'dark' : 'light']
  return { title: tone.title, bg, fg, line: `${fg}26`, press: `${fg}14`, avatar: { bg: dark ? `${fg}26` : 'rgba(255,255,255,0.75)', fg } }
}

type Row = { date: IsoDate; duty: Duty; slot: ShiftSlot; cell: TimetableCell | undefined; label: string; next?: boolean }

/**
 * The other rotas' cover, under Home's own on-call card and in its style: each person opens the day sheet (call and
 * WhatsApp). Same hours as the main card: on-call 17:00 (08:00 on weekends and holidays) to 08:00; specialists hand
 * over at 08:00.
 */
export function OtherRotas({ own, myId }: { own: Duty; myId: string | null }) {
  const now = new Date()
  const iso = (d: Date) => format(d, 'yyyy-MM-dd')
  const today = iso(now)
  const yesterday = iso(addDays(now, -1))
  const tomorrow = iso(addDays(now, 1))
  const timetable = useTimetable([...new Set([yesterday, today, tomorrow].map(d => d.slice(0, 7)))])
  const days = new Map((timetable.data ?? []).flatMap(m => m.days).map(d => [d.date, d]))
  const dayOf = (d: IsoDate) => days.get(d)
  const cell = (date: IsoDate, duty: Duty, slot: ShiftSlot) => days.get(date)?.cells.find(c => c.duty === duty && c.slot === slot)
  const cover = onCallNow(now, today, yesterday, dayOf)
  const after = nextOnCall(cover, today, tomorrow, dayOf)

  const onCall = (duty: Duty): Row[] => [
    { date: cover.date, duty, slot: 'OnCall', cell: cell(cover.date, duty, 'OnCall'), label: cover.hours },
    ...(after ? [{ date: after.date, duty, slot: 'OnCall' as const, cell: cell(after.date, duty, 'OnCall'), label: after.hours, next: true }] : []),
  ]
  const pair = (date: IsoDate, duty: Duty, slots: ShiftSlot[]): Row[] =>
    slots.map(slot => ({ date, duty, slot, cell: cell(date, duty, slot), label: SLOT_ROLE[duty][slot]!.replace(/^.* · /, '') }))

  const cards: { duty: Duty; onCall: boolean; rows: Row[] }[] = [
    { duty: 'Primary', onCall: true, rows: onCall('Primary') },
    { duty: 'Second', onCall: true, rows: onCall('Second') },
    { duty: 'Dsa', onCall: true, rows: onCall('Dsa') },
    { duty: 'Specialist', onCall: false, rows: pair(now.getHours() < 8 ? yesterday : today, 'Specialist', ['SpecialistOmfs', 'SpecialistPaeds']) },
  ]
  // Skip the user's own on-call rota (the main card above shows it), and anyone not on the published rota.
  const shown = cards
    .filter(c => !(c.onCall && c.duty === own))
    .map(c => ({ ...c, rows: c.rows.filter(r => r.cell?.name) }))
    .filter(c => c.rows.length && !c.rows[0].next)
  return <>{shown.map(c => <CoverCard key={`${c.duty}${c.rows[0].slot}`} duty={c.duty} rows={c.rows} myId={myId} />)}</>
}

function CoverCard({ duty, rows, myId }: { duty: Duty; rows: Row[]; myId: string | null }) {
  const t = useTheme()
  const tone = useRotaTone(duty)
  const router = useRouter()
  const open = (r: Row) => router.push({ pathname: '/day/[date]', params: { date: r.date, duty: r.duty, slot: r.slot } })
  return (
    <View style={[styles.coverCard, { backgroundColor: tone.bg, borderColor: tone.bg }]}>
      <Text style={[styles.title, { color: tone.fg }]} accessibilityRole="header">{tone.title}</Text>
      {rows.map((r, i) => {
        const name = r.cell!.name!
        const mine = !!myId && r.cell?.personId === myId
        // Equal people (the OMFS and Paeds specialists) in zone 1's style; who takes over on the quieter strip, as on the main card.
        return r.next ? (
          <Pressable key={i} onPress={() => open(r)} accessibilityRole="button" accessibilityLabel={`Next: ${name}, ${r.label}`}
            accessibilityHint="Shows the officer, with call and WhatsApp"
            style={({ pressed }) => [styles.nextRow, { borderTopColor: tone.line }, pressed && { backgroundColor: tone.press }]}>
            <Avatar name={name} size={30} mine={mine} tone={tone.avatar} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.nextMeta}>
                <View style={[styles.nextBadge, { backgroundColor: tone.line }]}>
                  <Text style={[styles.nextBadgeText, { color: tone.fg }]}>NEXT</Text>
                </View>
                <Text style={[styles.metaSmall, { color: tone.fg }]}>{r.label}</Text>
              </View>
              <Text style={[styles.nextName, { color: t.ink }]} numberOfLines={2}>{mine ? 'You' : name}</Text>
            </View>
            <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />
          </Pressable>
        ) : (
          <Pressable key={i} onPress={() => open(r)} accessibilityRole="button" accessibilityHint="Shows the officer, with call and WhatsApp"
            style={({ pressed }) => [styles.coverRow, i > 0 && { borderTopWidth: 1, borderTopColor: tone.line }, pressed && { backgroundColor: tone.press }]}>
            <Avatar name={name} mine={mine} size={42} tone={tone.avatar} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.metaText, { color: tone.fg }]}>{r.label}</Text>
              <Text style={[styles.coverName, { color: t.ink, marginTop: 2 }]} numberOfLines={2}>{mine ? 'You' : name}</Text>
            </View>
            <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />
          </Pressable>
        )
      })}
    </View>
  )
}

/** The day sheet's lookup for another rota's person: that month's timetable. */
export function useTimetableCell(date: IsoDate, duty: Duty | undefined, slot: ShiftSlot | undefined) {
  const timetable = useTimetable(duty ? [date.slice(0, 7)] : [])
  const day = timetable.data?.flatMap(m => m.days).find(d => d.date === date)
  return { day, cell: day?.cells.find(c => c.duty === duty && c.slot === slot), isLoading: timetable.isLoading }
}

// Copied from Home's own on-call card, so these read as the same card.
const styles = StyleSheet.create({
  title: { fontSize: 13, fontWeight: '700', paddingHorizontal: 16, paddingTop: 14, marginBottom: -6 },
  coverCard: { borderRadius: 20, borderWidth: 1, overflow: 'hidden', boxShadow: '0 2px 10px -2px rgba(15, 23, 42, 0.04)' },
  coverRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  coverName: { fontSize: 16, fontWeight: '700', lineHeight: 20 },
  metaText: { fontSize: 12.5, fontWeight: '500' },
  metaSmall: { fontSize: 11.5, fontWeight: '500' },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: 1 },
  nextMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 3 },
  nextBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  nextBadgeText: { fontSize: 9.5, fontWeight: '700', letterSpacing: 0.6 },
  nextName: { fontSize: 13.5, fontWeight: '600', lineHeight: 18 },
})
