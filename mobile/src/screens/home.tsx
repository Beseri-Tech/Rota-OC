import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { WEB_URL } from '@/api/client'
import { useMe, usePeriods, useShifts } from '@/api/queries'
import type { Period } from '@/api/types'
import { Card, Empty, ErrorState, Freshness, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

/** A leave deadline this close turns amber (design review: amber only when it needs attention soon). */
const SOON_DAYS = 3

const greeting = (hour: number) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')
const daysUntil = (iso: string) => differenceInCalendarDays(parseISO(iso), new Date())
const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`)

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

  const all = [...(shifts.data ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const next = all.find(s => s.date >= today)
  const thisMonth = all.filter(s => s.date.startsWith(month))
  const openForLeave = (periods.data ?? [])
    .filter(p => p.status === 'Open' && p.leaveDeadline && p.leaveDeadline >= today)
    .sort((a, b) => a.leaveDeadline!.localeCompare(b.leaveDeadline!))[0]
  const firstName = (me.data?.personName ?? '').split(/\s+/)[0]

  const refreshing = (me.isRefetching || shifts.isRefetching) && !me.isLoading
  const refresh = () => { void me.refetch(); void shifts.refetch(); void periods.refetch() }
  const failed = !shifts.data && (me.error ?? shifts.error)
  const loading = !shifts.data && (me.isLoading || shifts.isLoading)

  const leaveCard = openForLeave ? <LeaveOpen period={openForLeave} /> : null

  return (
    <ScrollView
      style={{ backgroundColor: t.appBg }}
      contentContainerStyle={[styles.page, { paddingTop: insets.top + space.md }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.brand} progressViewOffset={insets.top} />}>
      <View style={{ gap: space.xs }}>
        <Text style={[ui.meta, { color: t.text2 }]}>{format(now, 'EEEE, d MMMM')}</Text>
        <Text style={[ui.h1, { color: t.ink }]} numberOfLines={1}>
          {greeting(now.getHours())}{firstName ? `, ${firstName}` : ''}
        </Text>
      </View>

      {failed ? (
        <ErrorState message={failed.message} onRetry={refresh} />
      ) : loading ? (
        <Text style={[ui.meta, { color: t.text2 }]}>Loading...</Text>
      ) : me.data && !me.data.personId ? (
        <Empty title="No on-call shifts" hint="This account is not an officer on the rota." />
      ) : next ? (
        <>
          <View style={[styles.hero, { backgroundColor: t.heroBg }]}>
            <Text style={[ui.meta, { color: t.onHero, opacity: 0.85 }]}>Next on call</Text>
            <Text style={[styles.heroDate, { color: t.onHero }]}>{format(parseISO(next.date), 'EEE, d MMM')}</Text>
            <Text style={[ui.meta, { color: t.onHero, opacity: 0.85 }]}>
              {capitalise(inDays(daysUntil(next.date)))} · {next.holidayName ?? (next.isWeekendHoliday ? 'Weekend shift' : 'Weekday shift')}
              {next.inReview ? ' · provisional' : ''}
            </Text>
          </View>

          {leaveCard}

          <View style={{ gap: space.sm }}>
            <Text style={[ui.label, { color: t.text2 }]}>My shifts in {format(now, 'MMMM')}</Text>
            <Card style={{ paddingVertical: 0, gap: 0, borderWidth: StyleSheet.hairlineWidth, borderColor: t.line }}>
              {thisMonth.length === 0 ? (
                <Text style={[ui.body, { color: t.text2, paddingVertical: space.md }]}>No shifts this month.</Text>
              ) : (
                thisMonth.map((s, i) => (
                  <View key={s.date} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line }, s.date < today && { opacity: 0.5 }]}>
                    <View style={[styles.dateTile, { backgroundColor: t.shiftBg }]}>
                      <Text style={{ fontSize: 11, color: t.shiftText }}>{format(parseISO(s.date), 'EEE')}</Text>
                      <Text style={{ fontSize: 16, fontWeight: '600', color: t.shiftText }}>{format(parseISO(s.date), 'd')}</Text>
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
          {leaveCard}
          <View style={{ gap: space.sm }}>
            <Text style={[ui.label, { color: t.text2 }]}>Your schedule</Text>
            <Card style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: t.line }}>
              <Text style={[ui.body, { color: t.ink }]}>No upcoming shifts in the published rota.</Text>
              <Pressable onPress={() => router.navigate('/(tabs)/(rota)')} accessibilityRole="link" hitSlop={8} style={{ alignSelf: 'flex-start' }}>
                <Text style={[ui.body, { color: t.brand, fontWeight: '600' }]}>View rota</Text>
              </Pressable>
            </Card>
          </View>
        </>
      )}
      {shifts.data ? <Freshness updatedAt={shifts.dataUpdatedAt} error={shifts.error ?? me.error} onRetry={refresh} /> : null}
    </ScrollView>
  )
}

function LeaveOpen({ period }: { period: Period }) {
  const t = useTheme()
  const left = daysUntil(period.leaveDeadline!)
  const soon = left <= SOON_DAYS
  return (
    <View style={[styles.leave, soon ? { backgroundColor: t.warnBg } : { backgroundColor: t.card, borderColor: t.line, borderWidth: StyleSheet.hairlineWidth }]}>
      <View style={{ gap: space.xs }}>
        <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>Leave is open for {period.name}</Text>
        <Text style={[ui.meta, { color: soon ? t.warnText : t.text2 }]}>
          Closes {format(parseISO(period.leaveDeadline!), 'EEEE, d MMMM')} · {left === 0 ? 'closes today' : left === 1 ? '1 day left' : `${left} days left`}
        </Text>
      </View>
      <Pressable
        onPress={() => void WebBrowser.openBrowserAsync(`${WEB_URL}/my-leave`)}
        accessibilityRole="link"
        accessibilityHint="Opens the website"
        style={({ pressed }) => [styles.leaveButton, { backgroundColor: t.brand, opacity: pressed ? 0.8 : 1 }]}>
        <Text style={[ui.meta, { color: t.onBrand, fontWeight: '600', fontSize: 14 }]}>Enter leave on the web ↗</Text>
      </Pressable>
    </View>
  )
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingBottom: space.xl, gap: space.lg },
  hero: { borderRadius: radius.card, padding: space.page, gap: space.xs },
  heroDate: { fontSize: 32, fontWeight: '700', letterSpacing: -0.5, marginVertical: 2 },
  leave: { borderRadius: radius.card, padding: space.md, gap: space.md },
  leaveButton: { minHeight: 44, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, paddingVertical: space.sm },
  dateTile: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
})
