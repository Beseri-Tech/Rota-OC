import { addDays, eachMonthOfInterval, endOfMonth, format, getDay, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useMe, usePeriods, useRota } from '@/api/queries'
import type { Period, RotaDay } from '@/api/types'
import { Empty, ErrorState, Freshness, Icon, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'
import { initials } from '@/utils/names'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const iso = (d: Date) => format(d, 'yyyy-MM-dd')


export function Rota() {
  const t = useTheme()
  const router = useRouter()
  const me = useMe()
  const periods = usePeriods()
  // Officers see a rota once it is in review (they can swap there) as well as once it is published.
  const published = useMemo(
    () => (periods.data ?? []).filter(p => p.status === 'Published' || p.status === 'Review')
      .sort((a, b) => b.startDate.localeCompare(a.startDate)),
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
      {period ? <PeriodPicker periods={published} current={period} onPick={setChosen} /> : null}

      {rota.data ? (
        <>
          {/* Design review: the personal summary is secondary text under the period dates, so the first month sits higher. */}
          <Text style={[ui.meta, { color: t.text2, marginTop: -space.sm }]}>
            {myCount === 0 ? 'No on-call days for you this period' : `You're on call ${myCount} ${myCount === 1 ? 'day' : 'days'} this period`}
            {rota.data.inReview ? ' · in review, may change' : ''}
          </Text>

          <Legend t={t} />

          {months.map(m => (
            <View key={m.key} style={[styles.month, { backgroundColor: t.card, borderColor: t.line }]}>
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
                            // Today on your own shift: an ink ring, so it still shows on the teal fill.
                            borderColor: isToday ? (mine ? t.ink : t.brand) : 'transparent',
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

/** The period button: always shown, opens a list of the periods with a rota (published or in review). */
function PeriodPicker({ periods, current, onPick }: { periods: Period[]; current: Period; onPick: (id: string) => void }) {
  const t = useTheme()
  const [open, setOpen] = useState(false)
  const status = (p: Period) => (p.status === 'Review' ? 'In review' : 'Published')
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Rota period: ${current.name}. Change period`}
        style={({ pressed }) => [styles.picker, { backgroundColor: t.card, borderColor: pressed ? t.brand : t.line }]}>
        <Icon name={{ ios: 'calendar', md: 'calendar_month' }} color={t.brand} size={20} />
        <View style={{ flex: 1 }}>
          <Text style={[ui.meta, { color: t.text2 }]}>Rota period</Text>
          <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]} numberOfLines={1}>{current.name}</Text>
        </View>
        <Icon name={{ ios: 'chevron.down', md: 'expand_more' }} color={t.brand} size={22} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent navigationBarTranslucent>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close">
          <Pressable style={[styles.sheet, { backgroundColor: t.card }]} onPress={() => {}}>
            <Text style={[ui.h2, { color: t.ink, paddingHorizontal: space.page, paddingBottom: space.sm }]}>Choose a period</Text>
            {periods.map(p => {
              const on = p.id === current.id
              return (
                <Pressable
                  key={p.id}
                  onPress={() => { onPick(p.id); setOpen(false) }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={({ pressed }) => [styles.option, { backgroundColor: pressed ? t.surface : on ? t.brandSoft : 'transparent' }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[ui.body, { color: t.ink, fontWeight: on ? '600' : '400' }]}>{p.name}</Text>
                    <Text style={[ui.meta, { color: t.text2 }]}>
                      {format(parseISO(p.startDate), 'd MMM yyyy')} – {format(parseISO(p.endDate), 'd MMM yyyy')} · {status(p)}
                    </Text>
                  </View>
                  {on ? <Icon name={{ ios: 'checkmark', md: 'check' }} color={t.brand} size={20} /> : null}
                </Pressable>
              )
            })}
            {periods.length === 1 ? (
              <Text style={[ui.meta, { color: t.text2, paddingHorizontal: space.page, paddingTop: space.sm }]}>
                Other periods appear here once their rota is in review or published.
              </Text>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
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
      {item({ backgroundColor: t.surface }, 'Weekend / holiday')}
      {item({ borderWidth: 2, borderColor: t.brand }, 'Today')}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.md, paddingBottom: space.xl },
  picker: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 60, borderRadius: radius.card, borderWidth: 1, paddingHorizontal: space.md },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: radius.card + 4, borderTopRightRadius: radius.card + 4, paddingTop: space.lg, paddingBottom: space.xl + space.md },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.page, paddingVertical: space.sm },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  swatch: { width: 14, height: 14, borderRadius: 5 },
  month: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.md, gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, padding: 2 },
  weekday: { textAlign: 'center', paddingBottom: space.xs },
  day: { aspectRatio: 1, minHeight: 44, borderRadius: radius.control, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  num: { textAlign: 'center', fontSize: 15 },
  who: { fontSize: 10, fontWeight: '600', marginTop: -1 },
})
