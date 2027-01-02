import { addDays, eachMonthOfInterval, endOfMonth, format, getDay, parseISO } from 'date-fns'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useMe, usePeriods, useRota, useShifts } from '@/api/queries'
import type { RotaDay } from '@/api/types'
import { PeriodPicker } from '@/components/period-picker'
import { Empty, ErrorState, Freshness, Icon, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'
import { initials } from '@/utils/names'
import { usePullRefresh } from '@/utils/pull-refresh'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const iso = (d: Date) => format(d, 'yyyy-MM-dd')


export function Rota() {
  const t = useTheme()
  const router = useRouter()
  const me = useMe()
  const periods = usePeriods()
  // Officers see a rota once it is in review (they can swap there) as well as once it is published. Someone managing
  // several rotas gets them all from the server: this tab lists their own (all of them when they aren't on call).
  const own = me.data?.duty
  const published = useMemo(
    () => (periods.data ?? []).filter(p => (p.status === 'Published' || p.status === 'Review') && (!own || (p.duty ?? 'Primary') === own))
      .sort((a, b) => b.startDate.localeCompare(a.startDate)),
    [periods.data, own],
  )
  // ?period= from a notice (review, published, a changed date) opens that period; the param is then cleared so the
  // same notice can open it again after the officer picks another.
  const { period: wanted } = useLocalSearchParams<{ period?: string }>()
  const [chosen, setChosen] = useState<string | null>(wanted ?? null)
  const [seen, setSeen] = useState(wanted)
  if (wanted !== seen) {
    setSeen(wanted)
    if (wanted) setChosen(wanted)
  }
  useEffect(() => { if (wanted) router.setParams({ period: undefined }) }, [wanted, router])
  const today = todayIso()
  const period = published.find(p => p.id === chosen)
    ?? published.find(p => p.startDate <= today && today <= p.endDate)
    ?? published[0]
  const rota = useRota(period?.id)
  const mineId = me.data?.personId
  const shifts = useShifts(mineId)
  const { refreshing, onRefresh: refresh } = usePullRefresh(() => Promise.all([periods.refetch(), rota.refetch(), shifts.refetch()]))

  // A rota in review that isn't the one on screen: say so, with my provisional dates in it.
  const review = published.find(p => p.status === 'Review' && p.id !== period?.id)
  const reviewMine = (shifts.data ?? []).filter(s => s.periodId === review?.id && s.date >= today).map(s => s.date).sort()

  // A day's first row is its main one (on call; OMFS on a specialist rota), so later rows (day call) don't replace it.
  const byDate = useMemo(() => {
    const map = new Map<string, RotaDay>()
    for (const d of rota.data?.days ?? []) if (!map.has(d.date)) map.set(d.date, d)
    return map
  }, [rota.data])
  const myDays = useMemo(() => (rota.data?.days ?? []).filter(d => mineId && d.personId === mineId).map(d => d.date).sort(), [rota.data, mineId])
  const myCount = myDays.length
  const nextMine = myDays.find(d => d >= today)

  // One Sunday-first grid per calendar month the period touches; days outside the period are blank.
  const months = useMemo(() => {
    if (!rota.data) return []
    const start = parseISO(rota.data.period.startDate)
    const end = parseISO(rota.data.period.endDate)
    return eachMonthOfInterval({ start, end }).map(first => {
      const cells: (string | null)[] = Array(getDay(first)).fill(null)
      for (let d = first; d <= endOfMonth(first); d = addDays(d, 1)) cells.push(iso(d))
      while (cells.length % 7) cells.push(null)
      const month = iso(first).slice(0, 7)
      return { key: iso(first), title: format(first, 'MMMM yyyy'), cells, mine: myDays.filter(d => d.startsWith(month)).length }
    })
  }, [rota.data, myDays])

  if (!periods.data && periods.error) return <ErrorState message={periods.error.message} onRetry={refresh} />
  if (periods.data && !period) return <Empty title="No published rota yet" hint="The rota appears here once it is published." />

  const open = (d: RotaDay) =>
    router.push({ pathname: '/day/[date]', params: { date: d.date, periodId: period!.id } })

  return (
    <>
    {/* Every rota's shifts for the month (first and second caller, DSA, specialists). */}
    <Stack.Screen options={{ headerRight: () => (
      <Pressable onPress={() => router.push('/(tabs)/(rota)/timetable')} accessibilityRole="button" hitSlop={8} style={styles.headerButton}>
        <Icon name={{ ios: 'tablecells', md: 'table_view' }} color={t.brand} size={20} />
        <Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>Timetable</Text>
      </Pressable>
    ) }} />
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.brand} />}>
      {period ? <PeriodPicker
          periods={published} current={period} onPick={setChosen} label="Rota period"
          status={p => (p.status === 'Review' ? { label: 'In review', tone: 'review' }
            : p.endDate < today ? { label: 'Past', tone: 'past' }
            : p.startDate > today ? { label: 'Upcoming', tone: 'upcoming' }
            : { label: 'Current', tone: 'current' })}
          hint="Other periods appear here once their rota is in review or published." /> : null}

      {review ? (
        <Pressable
          onPress={() => setChosen(review.id)}
          accessibilityRole="button"
          accessibilityHint="Shows that rota"
          style={({ pressed }) => [styles.review, { backgroundColor: t.warnBg, opacity: pressed ? 0.85 : 1 }]}>
          <Icon name={{ ios: 'eye', md: 'visibility' }} color={t.warnText} size={20} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[ui.body, { color: t.warnText, fontWeight: '600' }]}>{review.name} rota is in review</Text>
            <Text style={[ui.meta, { color: t.warnText }]}>
              {reviewMine.length
                ? `${reviewMine.length} ${reviewMine.length === 1 ? 'shift' : 'shifts'} for you · first ${format(parseISO(reviewMine[0]), 'EEE d MMM')}`
                : 'No shifts for you · ask for a swap if you need one.'}
            </Text>
          </View>
          <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.warnText} size={18} />
        </Pressable>
      ) : null}

      {rota.data ? (
        <>
          {/* Your period at a glance: two stats in one quiet card, so the first month still sits high. */}
          <View style={[styles.summary, { backgroundColor: t.card, borderColor: t.line }]}>
            <View style={styles.stat}>
              <Text style={[ui.meta, { color: t.text2 }]}>Your on-call days</Text>
              <Text style={[styles.statValue, { color: t.ink }]}>{myCount}</Text>
            </View>
            <View style={[styles.statDivider, { backgroundColor: t.line }]} />
            <View style={styles.stat}>
              <Text style={[ui.meta, { color: t.text2 }]}>Your next</Text>
              <Text style={[styles.statValue, { color: nextMine ? t.brand : t.text3 }]} numberOfLines={1}>
                {nextMine ? format(parseISO(nextMine), 'EEE, d MMM') : myCount ? 'Done' : 'None'}
              </Text>
            </View>
          </View>

          <Legend t={t} />

          {months.map(m => (
            <View key={m.key} style={[styles.month, { backgroundColor: t.card, borderColor: t.line }]}>
              <View style={styles.monthHead}>
                <Text style={[ui.h2, { color: t.ink, flex: 1 }]}>{m.title}</Text>
                {m.mine > 0 ? (
                  <View style={[styles.minePill, { backgroundColor: t.brandSoft }]}>
                    <Text style={[styles.minePillText, { color: t.brand }]}>{m.mine} {m.mine === 1 ? 'shift' : 'shifts'}</Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.grid}>
                {WEEKDAYS.map((w, i) => (
                  <Text key={i} style={[styles.cell, ui.meta, styles.weekday, { color: i === 0 || i === 6 ? t.text2 : t.text3, fontWeight: i === 0 || i === 6 ? '700' : '500' }]}>{w}</Text>
                ))}
                {m.cells.map((date, i) => {
                  const day = date ? byDate.get(date) : undefined
                  if (!date || !day) {
                    return (
                      <View key={date ?? `b${i}`} style={styles.cell}>
                        {date ? (
                          <View style={[styles.day, { borderColor: 'transparent' }]}>
                            <Text style={[styles.num, { color: t.text3, opacity: 0.35 }]}>{format(parseISO(date), 'd')}</Text>
                          </View>
                        ) : null}
                      </View>
                    )
                  }
                  const mine = myDays.includes(date)
                  const isToday = date === today
                  const holiday = !!day.holidayName
                  return (
                    <View key={date} style={styles.cell}>
                      <Pressable
                        onPress={() => open(day)}
                        accessibilityRole="button"
                        accessibilityLabel={`${format(parseISO(date), 'EEEE d MMMM')}, ${mine ? 'your shift' : day.personName ?? 'no one on call'}${day.holidayName ? `, ${day.holidayName}` : ''}`}
                        style={({ pressed }) => [
                          styles.day,
                          {
                            backgroundColor: mine ? t.heroBg : day.isWeekendHoliday ? t.surface : t.card,
                            // Your shifts share the Home card's teal light.
                            experimental_backgroundImage: mine ? `linear-gradient(to top right, ${t.heroBg}, ${t.heroTo})` : undefined,
                            // Today on your own shift: an ink ring, so it still shows on the teal fill.
                            borderColor: isToday ? (mine ? t.ink : t.brand) : 'transparent',
                            transform: [{ scale: pressed ? 0.94 : 1 }],
                          },
                        ]}>
                        {holiday ? <View style={[styles.holidayDot, { backgroundColor: mine ? t.onBrand : t.holidayText }]} /> : null}
                        <Text style={[styles.num, { color: mine ? t.onBrand : holiday ? t.holidayText : t.ink, fontWeight: mine || isToday ? '700' : '500' }]}>
                          {format(parseISO(date), 'd')}
                        </Text>
                        {mine ? (
                          <Text style={[styles.who, { color: t.onBrand }]}>You</Text>
                        ) : day.personName ? (
                          <View style={[styles.chip, { backgroundColor: day.isWeekendHoliday ? t.card : t.surface }]}>
                            <Text style={[styles.who, { color: t.text2 }]} numberOfLines={1}>{initials(day.personName)}</Text>
                          </View>
                        ) : null}
                      </Pressable>
                    </View>
                  )
                })}
              </View>
            </View>
          ))}
          <Text style={[ui.meta, { color: t.text3, textAlign: 'center' }]}>Tap a day to see who is on call.</Text>
        </>
      ) : rota.error ? (
        <ErrorState message={rota.error.message} onRetry={refresh} />
      ) : (
        <Text style={[ui.meta, { color: t.text3 }]}>Loading...</Text>
      )}
      <Freshness updatedAt={rota.dataUpdatedAt} error={rota.data ? rota.error : null} onRetry={refresh} />
    </ScrollView>
    </>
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
      {item({ backgroundColor: t.brand }, 'You')}
      {item({ backgroundColor: t.surface }, 'Weekend')}
      {item({ width: 6, height: 6, borderRadius: 3, backgroundColor: t.holidayText, margin: 4 }, 'Holiday')}
      {item({ borderWidth: 2, borderColor: t.brand }, 'Today')}
    </View>
  )
}

const styles = StyleSheet.create({
  headerButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  page: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.md, paddingBottom: space.xl },
  picker: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 60, borderRadius: radius.card, borderWidth: 1, paddingHorizontal: space.md },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: radius.card + 4, borderTopRightRadius: radius.card + 4, paddingTop: space.lg, paddingBottom: space.xl + space.md },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.page, paddingVertical: space.sm },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  swatch: { width: 14, height: 14, borderRadius: 5 },
  summary: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, paddingVertical: space.sm + 4, paddingHorizontal: space.md, gap: space.md },
  stat: { flex: 1, gap: 2 },
  statValue: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
  review: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, borderRadius: radius.card, paddingVertical: space.sm + 4, paddingHorizontal: space.md },
  monthHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  minePill: { borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 3 },
  minePillText: { fontSize: 12, fontWeight: '600' },
  month: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.md, gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, padding: 2.5 },
  weekday: { textAlign: 'center', paddingBottom: space.xs },
  // A small tile per day: number on top, the officer as a mini chip below (solid teal "You" for your shifts).
  day: { aspectRatio: 0.84, minHeight: 48, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center', gap: 3 },
  num: { textAlign: 'center', fontSize: 15, fontVariant: ['tabular-nums'] },
  chip: { borderRadius: radius.pill, paddingHorizontal: 5, paddingVertical: 1, maxWidth: '92%' },
  who: { fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
  holidayDot: { position: 'absolute', top: 4, right: 4, width: 5, height: 5, borderRadius: 2.5 },
})
