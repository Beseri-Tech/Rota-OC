import { format, parseISO } from 'date-fns'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useMe, useShifts } from '@/api/queries'
import { Card, Empty, ErrorState, Freshness, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'
import { daysAway, todayIso } from '@/utils/dates'

export function Home() {
  const t = useTheme()
  const me = useMe()
  const shifts = useShifts(me.data?.personId)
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
          <View style={[styles.hero, { backgroundColor: next ? t.brand : t.card }]}>
            <View style={styles.heroLabel}>
              <Icon name={{ ios: 'stethoscope', md: 'stethoscope' }} color={next ? t.onBrand : t.text3} size={16} />
              <Text style={[ui.meta, { color: next ? t.onBrand : t.text3, fontWeight: '600' }]}>Next on call</Text>
            </View>
            {next ? (
              <>
                <Text style={[ui.h1, { color: t.onBrand }]}>{format(parseISO(next.date), 'EEEE d MMMM')}</Text>
                <Text style={[ui.body, { color: t.onBrand, opacity: 0.85 }]}>
                  {capitalise(daysAway(next.date))} · {next.periodName}
                  {next.holidayName ? ` · ${next.holidayName}` : ''}
                </Text>
                {next.inReview ? (
                  <View style={[styles.pill, { backgroundColor: 'rgba(255,255,255,0.18)' }]}>
                    <Text style={[ui.meta, { color: t.onBrand }]}>Provisional: rota still in review</Text>
                  </View>
                ) : null}
              </>
            ) : (
              <Text style={[ui.body, { color: t.text2 }]}>No on-call in the published rota yet.</Text>
            )}
          </View>

          <View style={{ gap: space.sm }}>
            <Text style={[ui.label, { color: t.text3 }]}>This month · {format(parseISO(`${month}-01`), 'MMMM')}</Text>
            <Card style={{ padding: 0, gap: 0 }}>
              {mine.length === 0 ? (
                <Text style={[ui.body, { color: t.text2, padding: space.md }]}>No shifts this month.</Text>
              ) : (
                mine.map((s, i) => {
                  const past = s.date < today
                  return (
                    <View key={s.date} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line }, past && { opacity: 0.55 }]}>
                      <View style={[styles.dateTile, { backgroundColor: s.isWeekendHoliday ? t.shiftBg : t.surface }]}>
                        <Text style={[ui.meta, { color: s.isWeekendHoliday ? t.shiftText : t.text3, fontSize: 11 }]}>{format(parseISO(s.date), 'EEE').toUpperCase()}</Text>
                        <Text style={[ui.h2, { color: s.isWeekendHoliday ? t.shiftText : t.ink }]}>{format(parseISO(s.date), 'd')}</Text>
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[ui.body, { color: t.ink }]}>{format(parseISO(s.date), 'EEEE d MMMM')}</Text>
                        <Text style={[ui.meta, { color: s.holidayName ? t.holidayText : t.text3 }]}>
                          {s.holidayName ?? (s.isWeekendHoliday ? 'Weekend' : 'Weekday')}
                        </Text>
                      </View>
                    </View>
                  )
                })
              )}
            </Card>
          </View>
          <Freshness updatedAt={shifts.dataUpdatedAt} error={shifts.error ?? me.error} onRetry={refresh} />
        </>
      )}
    </ScrollView>
  )
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const styles = StyleSheet.create({
  page: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  hero: { borderRadius: radius.card, padding: space.lg, gap: space.sm },
  heroLabel: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  pill: { alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: space.sm + 4, paddingVertical: space.xs, marginTop: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  dateTile: { width: 48, height: 52, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
})
