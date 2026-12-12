import { differenceInCalendarDays, format, isToday } from 'date-fns'
import { useNavigation } from 'expo-router'
import { useLayoutEffect } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useNotifications, useReadNotifications } from '@/api/queries'
import type { AppNotification } from '@/api/types'
import { Empty, ErrorState, Freshness, Icon, type IconName, styles as ui } from '@/components/ui'
import { space, type Theme, useTheme } from '@/theme'

type Tone = 'brand' | 'shift' | 'leave' | 'pref' | 'confirmed' | 'ok' | 'warn' | 'muted'

// Kinds from api/Rota.Api/Services/Notifier.cs.
const KINDS: Record<string, { icon: IconName; tone: Tone }> = {
  'published': { icon: { ios: 'megaphone', md: 'campaign' }, tone: 'shift' },
  'review': { icon: { ios: 'doc.text.magnifyingglass', md: 'rate_review' }, tone: 'shift' },
  'shift-changed': { icon: { ios: 'calendar.badge.clock', md: 'event_repeat' }, tone: 'muted' },
  'period-open': { icon: { ios: 'calendar.badge.plus', md: 'edit_calendar' }, tone: 'warn' },
  'swap-request': { icon: { ios: 'arrow.left.arrow.right', md: 'swap_horiz' }, tone: 'pref' },
  'swap-accepted': { icon: { ios: 'checkmark', md: 'check' }, tone: 'ok' },
  'swap-declined': { icon: { ios: 'xmark', md: 'close' }, tone: 'leave' },
  'swap-cancelled': { icon: { ios: 'arrow.uturn.backward', md: 'undo' }, tone: 'muted' },
  'confirmed-leave': { icon: { ios: 'beach.umbrella', md: 'beach_access' }, tone: 'ok' },
  'points': { icon: { ios: 'star', md: 'star' }, tone: 'confirmed' },
  'feedback': { icon: { ios: 'bubble.left', md: 'chat_bubble' }, tone: 'muted' },
}
const OTHER = { icon: { ios: 'bell', md: 'notifications' } as IconName, tone: 'muted' as Tone }

const toneColors = (t: Theme, tone: Tone) => ({
  brand: { bg: t.brandSoft, fg: t.brand },
  shift: { bg: t.shiftBg, fg: t.shiftText },
  leave: { bg: t.leaveBg, fg: t.leaveText },
  pref: { bg: t.prefBg, fg: t.prefText },
  confirmed: { bg: t.confirmedBg, fg: t.confirmedText },
  ok: { bg: t.okBg, fg: t.okText },
  warn: { bg: t.warnBg, fg: t.warnText },
  muted: { bg: t.surface, fg: t.text2 },
})[tone]

/** "9:12 am" today, "Thu" this week, "2 Dec" before that. */
function when(d: Date) {
  if (isToday(d)) return format(d, 'h:mm a').toLowerCase()
  return differenceInCalendarDays(new Date(), d) < 7 ? format(d, 'EEE') : format(d, 'd MMM')
}

function group(items: AppNotification[]) {
  const sections: { title: string; items: AppNotification[] }[] = [
    { title: 'Today', items: [] }, { title: 'This week', items: [] }, { title: 'Earlier', items: [] },
  ]
  for (const n of items) {
    const d = new Date(n.createdAt)
    sections[isToday(d) ? 0 : differenceInCalendarDays(new Date(), d) < 7 ? 1 : 2].items.push(n)
  }
  return sections.filter(s => s.items.length)
}

/**
 * "The admin changed the published Feb–Apr 2027 rota. You're now on call on Sat 6 Feb instead of Thu 4 Feb."
 * (AdminRotaEndpoints) -> the two dates, so the officer can compare them without the preview cutting one off.
 */
function shiftMove(n: AppNotification) {
  const m = n.kind === 'shift-changed' ? /now on call on (.+?) instead of (.+?)\.?$/.exec(n.body ?? '') : null
  return m ? { next: m[1], previous: m[2] } : null
}

export function Inbox() {
  const t = useTheme()
  const q = useNotifications()
  const { readOne, readAll } = useReadNotifications()
  const navigation = useNavigation()
  const unread = q.data?.unread ?? 0

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        unread > 0 ? (
          <Pressable onPress={() => readAll.mutate()} hitSlop={12} accessibilityRole="button">
            <Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>Mark all read</Text>
          </Pressable>
        ) : null,
    })
  }, [navigation, unread, readAll, t])

  if (!q.data && q.error) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />

  const sections = group(q.data?.items ?? [])

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={t.brand} />}>
      {sections.length === 0 ? (
        q.isLoading ? <Empty title="Loading..." /> : <Empty title="You're all caught up" hint="Swap requests and rota updates show up here." />
      ) : (
        sections.map(s => (
          <View key={s.title} style={{ gap: space.sm }}>
            <Text style={[ui.label, styles.heading, { color: t.text2 }]}>{s.title}</Text>
            <View style={[styles.block, { backgroundColor: t.card, borderColor: t.line }]}>
              {s.items.map((n, i) => {
                const kind = KINDS[n.kind] ?? OTHER
                const c = toneColors(t, kind.tone)
                const move = shiftMove(n)
                return (
                  <Pressable
                    key={n.id}
                    onPress={() => !n.read && readOne.mutate(n.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${n.read ? '' : 'Unread. '}${move ? `Your on-call date changed to ${move.next}, previously ${move.previous}` : n.title}`}
                    style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.surface }]}>
                    {i > 0 ? <View style={[styles.divider, { backgroundColor: t.line }]} /> : null}
                    <View style={[styles.icon, { backgroundColor: c.bg }]}>
                      <Icon name={kind.icon} color={c.fg} size={16} />
                    </View>
                    <View style={{ flex: 1, gap: space.xs }}>
                      <View style={styles.titleLine}>
                        <Text style={[styles.title, { color: t.ink, fontWeight: n.read ? '400' : '600' }]} numberOfLines={2}>
                          {move ? 'Your on-call date changed' : n.title}
                        </Text>
                        <Text style={[styles.time, { color: t.text2 }]}>{when(new Date(n.createdAt))}</Text>
                        {n.read ? null : <View style={[styles.dot, { backgroundColor: t.brand }]} accessibilityLabel="Unread" />}
                      </View>
                      {move ? (
                        <View style={styles.dates}>
                          <View style={styles.dateItem}>
                            <Text style={[styles.dateLabel, { color: t.text2 }]}>New date</Text>
                            <Text style={[styles.dateValue, { color: t.ink }]}>{move.next}</Text>
                          </View>
                          <View style={styles.dateItem}>
                            <Text style={[styles.dateLabel, { color: t.text2 }]}>Previously</Text>
                            <Text style={[styles.dateValue, { color: t.text2, textDecorationLine: 'line-through' }]}>{move.previous}</Text>
                          </View>
                        </View>
                      ) : n.body ? (
                        <Text style={[styles.body, { color: t.text2 }]} numberOfLines={3}>{n.body}</Text>
                      ) : null}
                    </View>
                  </Pressable>
                )
              })}
            </View>
          </View>
        ))
      )}
      <View style={styles.heading}>
        <Freshness updatedAt={q.dataUpdatedAt} error={q.data ? q.error : null} onRetry={() => void q.refetch()} />
      </View>
    </ScrollView>
  )
}

const ICON = 32

const styles = StyleSheet.create({
  // Design review: full-width white rows with fine dividers; headings and footer keep the 20 page margin.
  page: { paddingTop: space.md, paddingBottom: space.xl, gap: space.lg },
  heading: { marginHorizontal: space.page },
  block: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm + 4, paddingHorizontal: space.page, paddingVertical: space.md },
  divider: { position: 'absolute', top: 0, right: 0, left: space.page + ICON + space.sm + 4, height: StyleSheet.hairlineWidth },
  icon: { width: ICON, height: ICON, borderRadius: ICON / 2, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { flex: 1, fontSize: 16, lineHeight: 21 },
  time: { fontSize: 13 },
  body: { fontSize: 14, lineHeight: 19 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dates: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.xs },
  dateItem: { gap: 2, minWidth: 110 },
  dateLabel: { fontSize: 13 },
  dateValue: { fontSize: 16, fontWeight: '600' },
})
