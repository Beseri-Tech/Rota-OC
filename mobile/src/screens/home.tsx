import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useMe, useNotifications, usePeriods, useShifts } from '@/api/queries'
import { Card, Empty, ErrorState, Freshness, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'
import { daysAway, todayIso } from '@/utils/dates'

const greeting = (hour: number) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function Home() {
  const t = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const me = useMe()
  const shifts = useShifts(me.data?.personId)
  const periods = usePeriods()
  const unread = useNotifications().data?.unread ?? 0
  const now = new Date()
  const today = todayIso()
  const month = today.slice(0, 7)

  const all = [...(shifts.data ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const next = all.find(s => s.date >= today)
  const mine = all.filter(s => s.date.startsWith(month))
  // Needs you: a period open for leave, closing soonest first.
  const openForLeave = (periods.data ?? [])
    .filter(p => p.status === 'Open' && p.leaveDeadline && p.leaveDeadline >= today)
    .sort((a, b) => a.leaveDeadline!.localeCompare(b.leaveDeadline!))[0]
  const firstName = (me.data?.personName ?? '').split(/\s+/)[0]

  const refreshing = (me.isRefetching || shifts.isRefetching) && !me.isLoading
  const refresh = () => { void me.refetch(); void shifts.refetch(); void periods.refetch() }
  const failed = !shifts.data && (me.error ?? shifts.error)
  const loading = !shifts.data && (me.isLoading || shifts.isLoading)

  return (
    <ScrollView
      style={{ backgroundColor: t.appBg }}
      contentContainerStyle={[styles.page, { paddingTop: insets.top + space.md }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.brand} progressViewOffset={insets.top} />}>
      <View style={styles.header}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text style={[ui.meta, { color: t.text3 }]}>{format(now, 'EEEE, d MMMM')}</Text>
          <Text style={[ui.h2, { color: t.ink }]} numberOfLines={1}>
            {greeting(now.getHours())}{firstName ? `, ${firstName}` : ''}
          </Text>
        </View>
        <Pressable
          onPress={() => router.navigate('/(tabs)/(inbox)')}
          accessibilityRole="button"
          accessibilityLabel={unread ? `Inbox, ${unread} unread` : 'Inbox'}
          style={[styles.bell, { backgroundColor: t.card, boxShadow: t.shadow }]}>
          <Icon name={{ ios: 'bell', md: 'notifications' }} color={t.ink} size={22} />
          {unread > 0 ? (
            <View style={[styles.badge, { backgroundColor: t.error }]}>
              <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      {failed ? (
        <ErrorState message={failed.message} onRetry={refresh} />
      ) : loading ? (
        <Text style={[ui.meta, { color: t.text3 }]}>Loading...</Text>
      ) : me.data && !me.data.personId ? (
        <Empty title="No on-call shifts" hint="This account is not an officer on the rota." />
      ) : (
        <>
          {next ? (
            <View style={[styles.hero, { backgroundColor: t.heroBg, boxShadow: t.heroShadow }]}>
              <View style={{ gap: space.xs }}>
                <Text style={[ui.meta, { color: t.onHero, opacity: 0.85 }]}>Next on call</Text>
                <Text style={[ui.h1, { color: t.onHero, letterSpacing: -0.5 }]}>{format(parseISO(next.date), 'EEE d MMM')}</Text>
                <Text style={[ui.meta, { color: t.onHero, opacity: 0.85 }]}>
                  {capitalise(daysAway(next.date))} · {next.holidayName ?? (next.isWeekendHoliday ? 'weekend shift' : 'weekday shift')}
                  {next.inReview ? ' · provisional' : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => router.navigate('/(tabs)/(rota)')}
                accessibilityRole="button"
                style={[styles.heroButton, { backgroundColor: t.onHero }]}>
                <Text style={[ui.meta, { color: t.heroBg, fontWeight: '600' }]}>See the rota</Text>
              </Pressable>
            </View>
          ) : (
            <Card>
              <Text style={[ui.meta, { color: t.text3 }]}>Next on call</Text>
              <Text style={[ui.body, { color: t.text2 }]}>No on-call in the published rota yet.</Text>
            </Card>
          )}

          {openForLeave ? (
            <View style={{ gap: space.sm }}>
              <Text style={[ui.label, { color: t.text2 }]}>Needs you</Text>
              <View style={[styles.notice, { backgroundColor: t.warnBg }]}>
                <Icon name={{ ios: 'calendar', md: 'calendar_month' }} color={t.warnText} size={22} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>Leave for {openForLeave.name} is open</Text>
                  <Text style={[ui.meta, { color: t.warnText }]}>
                    Closes {format(parseISO(openForLeave.leaveDeadline!), 'EEE d MMM')}, {left(openForLeave.leaveDeadline!)}. Mark it on the website.
                  </Text>
                </View>
              </View>
            </View>
          ) : null}

          <View style={{ gap: space.sm }}>
            <Text style={[ui.label, { color: t.text2 }]}>My shifts in {format(now, 'MMMM')}</Text>
            <Card style={{ paddingVertical: space.xs, paddingHorizontal: space.md, gap: 0 }}>
              {mine.length === 0 ? (
                <Text style={[ui.body, { color: t.text3, paddingVertical: space.md }]}>No shifts this month.</Text>
              ) : (
                mine.map((s, i) => (
                  <View key={s.date} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line }, s.date < today && { opacity: 0.5 }]}>
                    <View style={[styles.dateTile, { backgroundColor: t.shiftBg }]}>
                      <Text style={{ fontSize: 11, color: t.shiftText }}>{format(parseISO(s.date), 'EEE')}</Text>
                      <Text style={{ fontSize: 16, fontWeight: '600', color: t.shiftText }}>{format(parseISO(s.date), 'd')}</Text>
                    </View>
                    <Text style={[ui.body, { flex: 1, color: t.ink }]}>
                      {s.holidayName ?? (s.isWeekendHoliday ? 'Weekend on call' : 'Weekday on call')}
                    </Text>
                    <Text style={[ui.meta, { color: t.text3 }]}>{s.date < today ? 'done' : when(s.date)}</Text>
                  </View>
                ))
              )}
            </Card>
          </View>
          <Freshness updatedAt={shifts.dataUpdatedAt} error={shifts.error ?? me.error} onRetry={refresh} />
        </>
      )}
    </ScrollView>
  )
}

function when(iso: string) {
  const n = differenceInCalendarDays(parseISO(iso), new Date())
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`
}

function left(iso: string) {
  const n = differenceInCalendarDays(parseISO(iso), new Date())
  return n === 0 ? 'today' : n === 1 ? '1 day left' : `${n} days left`
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.md, paddingBottom: space.xl, gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  bell: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 6, right: 6, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#ffffff', fontSize: 10, fontWeight: '700' },
  hero: { borderRadius: radius.card, padding: space.lg, gap: space.md },
  heroButton: { height: 44, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, borderRadius: 16, padding: space.md },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, paddingVertical: space.sm },
  dateTile: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
})
