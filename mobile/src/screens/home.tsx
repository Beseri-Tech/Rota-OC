import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import type { ReactNode } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { WEB_URL } from '@/api/client'
import { useMe, usePeriods, useRota, useShifts } from '@/api/queries'
import type { Period } from '@/api/types'
import { Card, Empty, ErrorState, Freshness, Icon, Logo, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

/** A leave deadline this close turns amber (design review: amber only when it needs attention soon). */
const SOON_DAYS = 3
const MINT = '#99f6e4'

const greeting = (hour: number) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')
const daysUntil = (iso: string) => differenceInCalendarDays(parseISO(iso), new Date())
const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`)
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function Home() {
  const t = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const me = useMe()
  const shifts = useShifts(me.data?.personId)
  const periods = usePeriods()
  const now = new Date()
  const today = todayIso()
  const month = today.slice(0, 7)

  // Who's covering today: the period holding today, once its rota is in review or published.
  const todayPeriod = (periods.data ?? []).find(p => p.startDate <= today && today <= p.endDate)
  const hasRota = todayPeriod?.status === 'Published' || todayPeriod?.status === 'Review'
  const todayRota = useRota(hasRota ? todayPeriod!.id : undefined)
  const todayDay = todayRota.data?.days.find(d => d.date === today)
  const myId = me.data?.personId
  const meToday = !!myId && todayDay?.personId === myId

  const all = [...(shifts.data ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const next = all.find(s => s.date >= today)
  const thisMonth = all.filter(s => s.date.startsWith(month))
  const openForLeave = (periods.data ?? [])
    .filter(p => p.status === 'Open' && p.leaveDeadline && p.leaveDeadline >= today)
    .sort((a, b) => a.leaveDeadline!.localeCompare(b.leaveDeadline!))[0]
  const firstName = (me.data?.personName ?? '').split(/\s+/).find(w => !/^dr\.?$/i.test(w)) ?? ''

  const refreshing = (me.isRefetching || shifts.isRefetching) && !me.isLoading
  const refresh = () => { void me.refetch(); void shifts.refetch(); void periods.refetch(); void todayRota.refetch() }
  const failed = !shifts.data && (me.error ?? shifts.error)
  const loading = !shifts.data && (me.isLoading || shifts.isLoading)
  const toRota = () => router.navigate('/(tabs)/(rota)')

  // Today's coverage as words: a name, "you", or why there is none.
  const todayText = meToday ? null
    : todayDay?.personName ?? (todayDay ? 'No one assigned' : todayPeriod && !hasRota ? "Today's rota isn't published yet" : 'No rota covers today')

  return (
    <ScrollView
      style={{ backgroundColor: t.appBg }}
      contentContainerStyle={[styles.page, { paddingTop: insets.top + space.md }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.brand} progressViewOffset={insets.top} />}>
      <View style={styles.header}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text style={[ui.meta, { color: t.text2 }]}>{format(now, 'EEEE, d MMMM')}</Text>
          <Text style={[ui.h1, { color: t.ink }]}>{greeting(now.getHours())}{firstName ? `, ${firstName}` : ''}</Text>
        </View>
        <Logo size={40} />
      </View>

      {failed ? (
        <ErrorState message={failed.message} onRetry={refresh} />
      ) : loading ? (
        <Text style={[ui.meta, { color: t.text2 }]}>Loading...</Text>
      ) : me.data && !me.data.personId ? (
        <Empty title="No on-call shifts" hint="This account is not an officer on the rota." />
      ) : next ? (
        <>
          <HeroCard t={t} label={next.date === today ? "You're on call today" : 'Next on call'} date={next.date}>
            <Text style={[styles.heroDate, { color: t.onHero }]}>{format(parseISO(next.date), 'EEE, d MMM')}</Text>
            <Text style={[ui.meta, { color: t.onHero, opacity: 0.85 }]}>
              {capitalise(inDays(daysUntil(next.date)))} · {next.holidayName ?? (next.isWeekendHoliday ? 'Weekend shift' : 'Weekday shift')}
              {next.inReview ? ' · provisional' : ''}
            </Text>
          </HeroCard>

          {todayText && next.date !== today ? (
            <Pressable onPress={toRota} accessibilityRole="link" accessibilityHint="Opens the rota"
              style={[styles.todayRow, { backgroundColor: t.card, borderColor: t.line }]}>
              <Icon name={{ ios: 'person', md: 'person' }} color={t.brand} size={20} />
              <View style={{ flex: 1 }}>
                <Text style={[ui.meta, { color: t.text2 }]}>On call today</Text>
                <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>{todayText}</Text>
              </View>
              <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />
            </Pressable>
          ) : null}

          {openForLeave ? <LeaveOpen period={openForLeave} /> : null}

          <View style={{ gap: space.sm }}>
            <Text style={[ui.label, { color: t.text2 }]}>My shifts in {format(now, 'MMMM')}</Text>
            <Card style={{ paddingVertical: 0, gap: 0, borderWidth: StyleSheet.hairlineWidth, borderColor: t.line }}>
              {thisMonth.length === 0 ? (
                <Text style={[ui.body, { color: t.text2, paddingVertical: space.md }]}>No shifts this month.</Text>
              ) : (
                thisMonth.map((s, i) => (
                  <View key={s.date} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line }, s.date < today && { opacity: 0.5 }]}>
                    <View style={[styles.dateTile, { backgroundColor: t.brandSoft }]}>
                      <Text style={{ fontSize: 11, color: t.brand }}>{format(parseISO(s.date), 'EEE')}</Text>
                      <Text style={{ fontSize: 16, fontWeight: '600', color: t.brand }}>{format(parseISO(s.date), 'd')}</Text>
                    </View>
                    <Text style={[ui.body, { flex: 1, color: t.ink }]}>
                      {s.holidayName ?? (s.isWeekendHoliday ? 'Weekend on call' : 'Weekday on call')}
                    </Text>
                    <Text style={[ui.meta, { color: t.text2 }]}>{s.date < today ? 'done' : inDays(daysUntil(s.date))}</Text>
                  </View>
                ))
              )}
            </Card>
          </View>
        </>
      ) : (
        <>
          <HeroCard t={t} label={meToday ? "You're on call today" : 'On call today'} date={today}>
            <Text style={[styles.heroName, { color: t.onHero }]}>{meToday ? todayDay?.personName : todayText}</Text>
            <Pressable onPress={toRota} accessibilityRole="link" hitSlop={8} style={{ alignSelf: 'flex-start', marginTop: space.xs }}>
              <Text style={[ui.body, { color: MINT, fontWeight: '600' }]}>View today’s rota →</Text>
            </Pressable>
          </HeroCard>

          {openForLeave ? <LeaveOpen period={openForLeave} /> : null}

          <View style={{ gap: space.sm }}>
            <Text style={[ui.label, { color: t.text2 }]}>Your schedule</Text>
            <Text style={[ui.body, { color: t.text2, marginLeft: space.xs }]}>No upcoming shifts for you.</Text>
          </View>
        </>
      )}
      {shifts.data ? <Freshness updatedAt={shifts.dataUpdatedAt} error={shifts.error ?? me.error} onRetry={refresh} /> : null}
    </ScrollView>
  )
}

/** The deep teal main card: text on the left, the calendar-and-moon art on the right (it shrinks for long names). */
function HeroCard({ t, label, date, children }: { t: Theme; label: string; date: string; children: ReactNode }) {
  return (
    <View style={[styles.hero, { backgroundColor: t.heroBg }]}>
      <View style={{ flex: 1, gap: space.xs }}>
        <Text style={[ui.meta, { color: MINT, fontWeight: '600' }]}>{label}</Text>
        {children}
      </View>
      <CalendarArt t={t} date={date} />
    </View>
  )
}

/** A small calendar page with the date highlighted and a crescent moon: the one illustration on Home. */
function CalendarArt({ t, date }: { t: Theme; date: string }) {
  return (
    <View style={styles.art} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.page_, { backgroundColor: t.onHero }]}>
        <View style={[styles.pageTop, { backgroundColor: MINT }]}>
          <Text style={[styles.pageMonth, { color: t.heroBg }]}>{format(parseISO(date), 'MMM').toUpperCase()}</Text>
        </View>
        <Text style={[styles.pageDay, { color: t.heroBg }]}>{format(parseISO(date), 'd')}</Text>
      </View>
      <View style={styles.moon}>
        <Icon name={{ ios: 'moon.fill', md: 'bedtime' }} color={MINT} size={22} />
      </View>
    </View>
  )
}

function LeaveOpen({ period }: { period: Period }) {
  const t = useTheme()
  const left = daysUntil(period.leaveDeadline!)
  const soon = left <= SOON_DAYS
  return (
    <View style={[styles.leave, soon ? { backgroundColor: t.warnBg } : { backgroundColor: t.card, borderColor: t.line, borderWidth: StyleSheet.hairlineWidth }]}>
      <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>Leave is open for {period.name}</Text>
      <View style={styles.leaveLine}>
        <Text style={[ui.meta, { flex: 1, color: soon ? t.warnText : t.text2 }]}>
          Closes {format(parseISO(period.leaveDeadline!), 'EEEE, d MMMM')} · {left === 0 ? 'closes today' : left === 1 ? '1 day left' : `${left} days left`}
        </Text>
        <Pressable
          onPress={() => void WebBrowser.openBrowserAsync(`${WEB_URL}/my-leave`)}
          accessibilityRole="link"
          accessibilityLabel="Enter leave on the website"
          style={({ pressed }) => [styles.leaveButton, { backgroundColor: t.brand, opacity: pressed ? 0.8 : 1 }]}>
          <Text style={[ui.meta, { color: t.onBrand, fontWeight: '600' }]}>Enter leave ↗</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingBottom: space.xl, gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.card, padding: space.page },
  heroDate: { fontSize: 32, fontWeight: '700', letterSpacing: -0.5, marginVertical: 2 },
  heroName: { fontSize: 20, fontWeight: '600', lineHeight: 26 },
  art: { width: 72, flexShrink: 1, minWidth: 48, aspectRatio: 72 / 80, justifyContent: 'flex-end' },
  page_: { width: '86%', aspectRatio: 1, borderRadius: 12, overflow: 'hidden', alignItems: 'center' },
  pageTop: { alignSelf: 'stretch', paddingVertical: 2, alignItems: 'center' },
  pageMonth: { fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  pageDay: { fontSize: 24, fontWeight: '700', marginTop: 2 },
  moon: { position: 'absolute', top: 0, right: 0 },
  todayRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 60, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.md },
  leave: { borderRadius: radius.card, padding: space.md, gap: space.sm },
  leaveLine: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  leaveButton: { minHeight: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, paddingVertical: space.sm },
  dateTile: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
})
