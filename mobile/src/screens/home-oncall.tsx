import { addDays, format } from 'date-fns'
import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native'

import { useOnCallNow, useTimetable } from '@/api/queries'
import type { Duty, IsoDate, ShiftSlot, TimetableCell } from '@/api/types'
import { Avatar } from '@/components/ui'
import { useTheme } from '@/theme'
import { onCallNow } from '@/utils/on-call-now'

/** A rota slot's name, for these cards and the day sheet. */
export const SLOT_ROLE: Record<Duty, Partial<Record<ShiftSlot, string>>> = {
  Primary: { OnCall: 'First caller' },
  Second: { OnCall: 'Second caller', DayCallOmfs: 'Day call · OMFS', DayCallPaeds: 'Day call · PAEDS' },
  Dsa: { OnCall: 'DSA on call' },
  Specialist: { SpecialistOmfs: 'Specialist · OMFS', SpecialistPaeds: 'Specialist · PAEDS' },
}

/** Each rota's colour, as the web's --rota-* (light), with the deep shade as background in dark mode. */
const ROTA_TONE: Record<Duty, { title: string; light: [string, string]; dark: [string, string] }> = {
  Primary: { title: 'First caller', light: ['#ccfbf1', '#115e59'], dark: ['#134e4a', '#ccfbf1'] },
  Second: { title: 'Second caller', light: ['#dbeafe', '#1e40af'], dark: ['#1e3a8a', '#dbeafe'] },
  Dsa: { title: 'DSA on call', light: ['#e2e8f0', '#334155'], dark: ['#334155', '#e2e8f0'] },
  Specialist: { title: 'Specialist on call', light: ['#ffedd5', '#9a3412'], dark: ['#431407', '#ffedd5'] },
}
/** The PAEDS specialist's own colour (violet), so the two specialist tiles tell apart; OMFS keeps the specialist orange. */
const PAEDS_TONE: { light: [string, string]; dark: [string, string] } = { light: ['#ede9fe', '#5b21b6'], dark: ['#2e1065', '#ede9fe'] }

/** Half way from a #rrggbb colour to white: the user's own on-call card wears a softer shade of its rota's tint. */
const soften = (hex: string) => '#' + [1, 3, 5].map(i => Math.round((parseInt(hex.slice(i, i + 2), 16) + 255) / 2).toString(16).padStart(2, '0')).join('')

/**
 * A Home on-call card's tint (the whole card in the rota's pale colour): background, text, hairlines and pressed
 * wash in the rota's own colour, and a light avatar disc.
 */
export function useRotaTone(duty: Duty, slot?: ShiftSlot, soft = false) {
  const dark = useColorScheme() === 'dark'
  const tone = ROTA_TONE[duty]
  const [tint, fg] = (slot === 'SpecialistPaeds' ? PAEDS_TONE : tone)[dark ? 'dark' : 'light']
  const bg = soft && !dark ? soften(tint) : tint
  return { title: tone.title, bg, fg, line: `${fg}26`, press: `${fg}14`, avatar: { bg: dark ? `${fg}26` : 'rgba(255,255,255,0.75)', fg } }
}

/**
 * The other rotas' cover, under Home's own on-call card: tinted tiles, two to a row; each opens the day sheet (call and
 * WhatsApp). Same hours as the main card: on-call 17:00 (08:00 on weekends and holidays) to 08:00; specialists hand
 * over at 08:00.
 */
export function OtherRotas({ own, myId }: { own: Duty; myId: string | null }) {
  const now = new Date()
  const iso = (d: Date) => format(d, 'yyyy-MM-dd')
  const today = iso(now)
  const yesterday = iso(addDays(now, -1))
  const timetable = useOnCallNow(today)
  const days = new Map((timetable.data?.days ?? []).map(d => [d.date, d]))
  const dayOf = (d: IsoDate) => days.get(d)
  const cell = (date: IsoDate, duty: Duty, slot: ShiftSlot) => days.get(date)?.cells.find(c => c.duty === duty && c.slot === slot)
  const cover = onCallNow(now, today, yesterday, dayOf)

  const specialistDate = now.getHours() < 8 ? yesterday : today
  const tiles: Tile[] = [
    ...(['Primary', 'Second', 'Dsa'] as const).filter(d => d !== own)
      .map(duty => ({ date: cover.date, duty, slot: 'OnCall' as const, title: ROTA_TONE[duty].title, hours: cover.hours })),
    { date: specialistDate, duty: 'Specialist', slot: 'SpecialistOmfs', title: SLOT_ROLE.Specialist.SpecialistOmfs!, hours: null },
    { date: specialistDate, duty: 'Specialist', slot: 'SpecialistPaeds', title: SLOT_ROLE.Specialist.SpecialistPaeds!, hours: null },
  ]
  // Anyone on the published rota now, two tiles to a row (an odd last one takes the full width).
  const shown = tiles.map(x => ({ ...x, cell: cell(x.date, x.duty, x.slot) })).filter(x => x.cell?.name)
  if (!shown.length) return null
  return (
    <View style={styles.tiles}>
      {shown.map(x => <RotaTile key={x.slot + x.duty} tile={x} cell={x.cell!} myId={myId} />)}
    </View>
  )
}

type Tile = { date: IsoDate; duty: Duty; slot: ShiftSlot; title: string; hours: string | null }

function RotaTile({ tile, cell, myId }: { tile: Tile; cell: TimetableCell; myId: string | null }) {
  const t = useTheme()
  const tone = useRotaTone(tile.duty, tile.slot)
  const router = useRouter()
  const mine = !!myId && cell.personId === myId
  const name = cell.name!
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/day/[date]', params: { date: tile.date, duty: tile.duty, slot: tile.slot } })}
      accessibilityRole="button" accessibilityLabel={`${tile.title}: ${mine ? 'You' : name}`} accessibilityHint="Shows the officer, with call and WhatsApp"
      style={({ pressed }) => [styles.tile, { backgroundColor: tone.bg, borderColor: tone.line }, pressed && { opacity: 0.85 }]}>
      <View style={[styles.tileTop, { backgroundColor: tone.fg }]} />
      <Text style={[styles.tileTitle, { color: tone.fg }]} numberOfLines={1}>{tile.title}</Text>
      <Avatar name={name} mine={mine} size={30} tone={tone.avatar} />
      <Text style={[styles.tileName, { color: t.ink }]} numberOfLines={2}>{mine ? 'You' : name}</Text>
      {cell.inReview ? <Text style={[styles.tileHours, { color: t.text3 }]} numberOfLines={1}>In review</Text> : null}
      {tile.hours ? <Text style={[styles.tileHours, { color: tone.fg }]} numberOfLines={1}>{tile.hours}</Text> : null}
    </Pressable>
  )
}

/** The day sheet's lookup for another rota's person: Home's three days (already loaded), else that month's timetable. */
export function useTimetableCell(date: IsoDate, duty: Duty | undefined, slot: ShiftSlot | undefined) {
  const today = format(new Date(), 'yyyy-MM-dd')
  const near = [format(addDays(new Date(), -1), 'yyyy-MM-dd'), today, format(addDays(new Date(), 1), 'yyyy-MM-dd')].includes(date)
  const now = useOnCallNow(today, !!duty && near)
  const month = useTimetable(duty && !near ? [date.slice(0, 7)] : [])
  const days = near ? now.data?.days : month.data?.flatMap(m => m.days)
  const day = days?.find(d => d.date === date)
  return { day, cell: day?.cells.find(c => c.duty === duty && c.slot === slot), isLoading: near ? now.isLoading : month.isLoading }
}

/** The tinted cards' lift: a soft shadow under the rota-coloured hairline border. */
export const CARD_SHADOW = '0 3px 10px -2px rgba(15, 23, 42, 0.12)'

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '45%', minHeight: 124, borderRadius: 16, borderWidth: 1, padding: 12, gap: 8, boxShadow: CARD_SHADOW },
  tileTop: { width: 28, height: 4, borderRadius: 2, opacity: 0.6 },
  tileTitle: { fontSize: 12, fontWeight: '700' },
  tileName: { fontSize: 14, fontWeight: '700', lineHeight: 18 },
  tileHours: { fontSize: 11.5, fontWeight: '500', marginTop: -4 },
})
