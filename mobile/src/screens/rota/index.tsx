import { Host, Picker } from '@expo/ui'
import { addDays, format, getDay, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useMe, usePeriods, useRota } from '@/api/queries'
import type { RotaDay } from '@/api/types'
import { Empty, ErrorState, Freshness, styles as ui } from '@/components/ui'
import { space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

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
  // Month grid: Sunday-first weeks from the week containing the start to the one containing the end.
  const cells = useMemo(() => {
    if (!rota.data) return []
    const start = parseISO(rota.data.period.startDate)
    const end = parseISO(rota.data.period.endDate)
    const out: (string | null)[] = Array(getDay(start)).fill(null)
    for (let d = start; d <= end; d = addDays(d, 1)) out.push(format(d, 'yyyy-MM-dd'))
    while (out.length % 7) out.push(null)
    return out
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
      {period ? (
        <Host matchContents>
          <Picker selectedValue={period.id} onValueChange={v => setChosen(String(v))} appearance="menu" accessibilityLabel="Rota period">
            {published.map(p => <Picker.Item key={p.id} label={p.name} value={p.id} />)}
          </Picker>
        </Host>
      ) : null}

      {rota.data ? (
        <>
          <View style={styles.grid}>
            {WEEKDAYS.map((w, i) => (
              <Text key={i} style={[styles.cell, ui.meta, { color: t.text3, textAlign: 'center' }]}>{w}</Text>
            ))}
            {cells.map((iso, i) => {
              if (!iso) return <View key={i} style={styles.cell} />
              const day = byDate.get(iso)
              const mine = !!day && !!mineId && day.personId === mineId
              return (
                <Pressable
                  key={iso}
                  disabled={!day}
                  onPress={() => day && open(day)}
                  accessibilityLabel={`${format(parseISO(iso), 'EEEE d MMMM')}${mine ? ', you are on call' : ''}`}
                  style={[
                    styles.cell, styles.day,
                    {
                      backgroundColor: mine ? t.shiftBg : day?.isWeekendHoliday ? t.surface : t.card,
                      borderColor: mine ? t.shiftBorder : t.line,
                    },
                  ]}>
                  <Text style={[ui.body, { color: mine ? t.shiftText : day?.holidayName ? t.holidayText : t.ink, fontWeight: mine ? '600' : '400' }]}>
                    {format(parseISO(iso), 'd')}
                  </Text>
                </Pressable>
              )
            })}
          </View>
          <Text style={[ui.meta, { color: t.text3 }]}>
            Highlighted days are your on-call shifts. Tap a day to see who is on call.
          </Text>
          {rota.data.inReview ? <Text style={[ui.meta, { color: t.text2 }]}>This rota is still in review and may change.</Text> : null}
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

const styles = StyleSheet.create({
  page: { padding: space.md, gap: space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, padding: 2 },
  day: { aspectRatio: 1, minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
})
