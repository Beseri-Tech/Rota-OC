import { format, parseISO } from 'date-fns'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useMe, useShifts } from '@/api/queries'
import { Card, Empty, ErrorState, Freshness, styles as ui } from '@/components/ui'
import { space, useTheme } from '@/theme'
import { daysAway, longDate, todayIso } from '@/utils/dates'

export function Home() {
  const t = useTheme()
  const me = useMe()
  const shifts = useShifts(me.data?.personId)
  const q = shifts
  const today = todayIso()
  const month = today.slice(0, 7)

  const all = [...(shifts.data ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const next = all.find(s => s.date >= today)
  const mine = all.filter(s => s.date.startsWith(month))
  const refreshing = (me.isRefetching || shifts.isRefetching) && !me.isLoading
  const refresh = () => { void me.refetch(); void shifts.refetch() }

  const failed = !shifts.data && (me.error ?? shifts.error)
  const loading = !shifts.data && (me.isLoading || shifts.isLoading)

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.brand} />}>
      {failed ? (
        <ErrorState message={failed.message} onRetry={refresh} />
      ) : loading ? (
        <Text style={[ui.meta, { color: t.text3 }]}>Loading...</Text>
      ) : me.data && !me.data.personId ? (
        <Empty title="No on-call shifts" hint="This account is not an officer on the rota." />
      ) : (
        <>
          <Card style={{ backgroundColor: t.shiftBg, borderColor: t.shiftBorder }}>
            <Text style={[ui.meta, { color: t.shiftText }]}>Next on call</Text>
            {next ? (
              <>
                <Text style={[ui.h1, { color: t.shiftText }]}>{longDate(next.date)}</Text>
                <Text style={[ui.body, { color: t.shiftText }]}>
                  {daysAway(next.date)} · {next.periodName}
                  {next.holidayName ? ` · ${next.holidayName}` : ''}
                </Text>
                {next.inReview ? <Text style={[ui.meta, { color: t.shiftText }]}>Provisional: the rota is still in review.</Text> : null}
              </>
            ) : (
              <Text style={[ui.body, { color: t.shiftText }]}>No on-call in the published rota yet.</Text>
            )}
          </Card>

          <View style={{ gap: space.sm }}>
            <Text style={[ui.h2, { color: t.ink }]}>My shifts this month</Text>
            <Card>
              {mine.length === 0 ? (
                <Text style={[ui.body, { color: t.text2 }]}>No shifts this month.</Text>
              ) : (
                mine.map(s => (
                  <View key={s.date} style={styles.row}>
                    <Text style={[ui.body, { color: t.ink }]}>{format(parseISO(s.date), 'EEE d MMM')}</Text>
                    <Text style={[ui.meta, { color: t.text3 }]}>
                      {s.holidayName ?? (s.isWeekendHoliday ? 'Weekend' : 'Weekday')}
                    </Text>
                  </View>
                ))
              )}
            </Card>
          </View>
          <Freshness updatedAt={q.dataUpdatedAt} error={shifts.error ?? me.error} onRetry={refresh} />
        </>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { padding: space.md, gap: space.lg },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space.xs },
})
