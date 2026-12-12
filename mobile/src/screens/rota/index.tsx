import { addDays, eachMonthOfInterval, endOfMonth, format, getDay, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useMe, usePeriods, useRota } from '@/api/queries'
import type { RotaDay } from '@/api/types'
import { Empty, ErrorState, Freshness, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const iso = (d: Date) => format(d, 'yyyy-MM-dd')

const initials = (name: string | null) =>
  (name ?? '').split(/\s+/).filter(w => w && w[0] === w[0].toUpperCase()).slice(0, 2).map(w => w[0]).join('')

export function Rota() {
  const t = useTheme()
  const router = useRouter()
  const me = useMe()
  const periods = usePeriods()
  const published = useMemo(
    () => (periods.data ?? []).filter(p => p.status === 'Published').sort((a, b) => b.startDate.localeCompare(a.startDate)),
    [periods.data],
  )
  const [chosen, setChosen] = useState<string | null>(null)
  const today = todayIso()
  const period = published.find(p => p.id === chosen)
    ?? published.find(p => p.startDate <= today && today <= p.endDate)
    ?? published[0]
  const rota = useRota(period?.id)
  const mineId = me.data?.personId
  const refresh = () => { void periods.refetch(); void rota.refetch() }

  const byDate = useMemo(() => new Map((rota.data?.days ?? []).map(d => [d.date, d])), [rota.data])
  const myCount = useMemo(() => (rota.data?.days ?? []).filter(d => mineId && d.personId === mineId).length, [rota.data, mineId])

  // One Sunday-first grid per calendar month the period touches; days outside the period are blank.
  const months = useMemo(() => {
    if (!rota.data) return []
    const start = parseISO(rota.data.period.startDate)
    const end = parseISO(rota.data.period.endDate)
    return eachMonthOfInterval({ start, end }).map(first => {
      const cells: (string | null)[] = Array(getDay(first)).fill(null)
      for (let d = first; d <= endOfMonth(first); d = addDays(d, 1)) cells.push(iso(d))
      while (cells.length % 7) cells.push(null)
      return { key: iso(first), title: format(first, 'MMMM yyyy'), cells }
    })
  }, [rota.data])

  if (!periods.data && periods.error) return <ErrorState message={periods.error.message} onRetry={refresh} />
  if (periods.data && !period) return <Empty title="No published rota yet" hint="The rota appears here once it is published." />

  const open = (d: RotaDay) =>
    router.push({ pathname: '/day/[date]', params: { date: d.date, periodId: period!.id } })

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={periods.isRefetching || rota.isRefetching} onRefresh={refresh} tintColor={t.brand} />}>
      {published.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipRow}
          accessibilityRole="tablist">
          {published.map(p => {
            const on = p.id === period?.id
            return (
              <Pressable key={p.id} onPress={() => setChosen(p.id)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={[styles.chip, { backgroundColor: on ? t.brand : t.card }]}>
                <Text style={[ui.meta, { color: on ? t.onBrand : t.text2, fontWeight: '600' }]}>{p.name}</Text>
              </Pressable>
            )
          })}
        </ScrollView>
      ) : period ? (
        <Text style={[ui.label, { color: t.text3 }]}>{period.name}</Text>
      ) : null}

      {rota.data ? (
        <>
          <View style={[styles.summary, { backgroundColor: t.card, boxShadow: t.shadow }]}>
            <Text style={[ui.body, { color: t.ink, flex: 1 }]}>
              {myCount === 0 ? 'You have no on-call days in this period.' : `You're on call ${myCount} ${myCount === 1 ? 'day' : 'days'}.`}
            </Text>
            {rota.data.inReview ? (
              <View style={[styles.badge, { backgroundColor: t.warnBg }]}>
                <Text style={[ui.meta, { color: t.ink }]}>In review</Text>
              </View>
            ) : null}
          </View>

          <Legend t={t} />

          {months.map(m => (
            <View key={m.key} style={[styles.month, { backgroundColor: t.card, boxShadow: t.shadow }]}>
              <Text style={[ui.h2, { color: t.ink }]}>{m.title}</Text>
              <View style={styles.grid}>
                {WEEKDAYS.map((w, i) => (
                  <Text key={i} style={[styles.cell, ui.meta, styles.weekday, { color: t.text3 }]}>{w}</Text>
                ))}
                {m.cells.map((date, i) => {
                  const day = date ? byDate.get(date) : undefined
                  if (!date || !day) {
                    return (
                      <View key={date ?? `b${i}`} style={styles.cell}>
                        {date ? (
                          <View style={[styles.day, { borderColor: 'transparent' }]}>
                            <Text style={[ui.body, styles.num, { color: t.text3, opacity: 0.35 }]}>{format(parseISO(date), 'd')}</Text>
                          </View>
                        ) : null}
                      </View>
                    )
                  }
                  const mine = !!mineId && day.personId === mineId
                  const isToday = date === today
                  const fg = mine ? t.onBrand : day.holidayName ? t.holidayText : t.ink
                  return (
                    <View key={date} style={styles.cell}>
                      <Pressable
                        onPress={() => open(day)}
                        accessibilityRole="button"
                        accessibilityLabel={`${format(parseISO(date), 'EEEE d MMMM')}, ${mine ? 'you are on call' : day.personName ?? 'no one on call'}${day.holidayName ? `, ${day.holidayName}` : ''}`}
                        style={({ pressed }) => [
                          styles.day,
                          {
                            backgroundColor: mine ? t.brand : day.isWeekendHoliday ? t.surface : 'transparent',
                            borderColor: isToday ? t.brand : 'transparent',
                            opacity: pressed ? 0.6 : 1,
                          },
                        ]}>
                        <Text style={[ui.body, styles.num, { color: fg, fontWeight: mine || isToday ? '700' : '500' }]}>
                          {format(parseISO(date), 'd')}
                        </Text>
                        <Text style={[styles.who, { color: mine ? t.onBrand : t.text3 }]} numberOfLines={1}>
                          {mine ? 'You' : initials(day.personName)}
                        </Text>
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
      {item({ backgroundColor: t.surface }, 'Weekend / holiday')}
      {item({ borderWidth: 2, borderColor: t.brand }, 'Today')}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { padding: space.md, gap: space.md, paddingBottom: space.xl },
  chipRow: { marginHorizontal: -space.md },
  chips: { paddingHorizontal: space.md, gap: space.sm },
  chip: { borderRadius: radius.pill, paddingHorizontal: space.md, minHeight: 40, justifyContent: 'center' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.card, padding: space.md },
  badge: { borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  swatch: { width: 14, height: 14, borderRadius: 5 },
  month: { borderRadius: radius.card, padding: space.md, gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, padding: 2 },
  weekday: { textAlign: 'center', paddingBottom: space.xs },
  day: { aspectRatio: 1, minHeight: 44, borderRadius: radius.control, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  num: { textAlign: 'center', fontSize: 15 },
  who: { fontSize: 10, fontWeight: '600', marginTop: -1 },
})
