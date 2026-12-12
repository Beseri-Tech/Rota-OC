import { differenceInCalendarDays, format, isToday } from 'date-fns'
import { useNavigation } from 'expo-router'
import { useLayoutEffect } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useNotifications, useReadNotifications } from '@/api/queries'
import type { AppNotification } from '@/api/types'
import { Empty, ErrorState, Freshness, Icon, type IconName, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'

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
            <Text style={[ui.label, { color: t.text2 }]}>{s.title}</Text>
            <View style={[styles.card, { backgroundColor: t.card, boxShadow: t.shadow }]}>
              {s.items.map((n, i) => {
                const kind = KINDS[n.kind] ?? OTHER
                const c = toneColors(t, kind.tone)
                return (
                  <Pressable
                    key={n.id}
                    onPress={() => !n.read && readOne.mutate(n.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${n.read ? '' : 'Unread. '}${n.title}`}
                    style={({ pressed }) => [
                      styles.row,
                      { backgroundColor: pressed ? t.surface : n.read ? 'transparent' : t.unreadBg },
                      i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line },
                    ]}>
                    <View style={[styles.icon, { backgroundColor: c.bg }]}>
                      <Icon name={kind.icon} color={c.fg} size={18} />
                    </View>
                    <View style={{ flex: 1, gap: space.xs }}>
                      <View style={styles.titleLine}>
                        <Text style={[styles.title, { color: t.ink, fontWeight: n.read ? '400' : '600' }]} numberOfLines={2}>{n.title}</Text>
                        <Text style={[styles.time, { color: t.text3 }]}>{when(new Date(n.createdAt))}</Text>
                      </View>
                      {n.body ? <Text style={[styles.body, { color: t.text2 }]} numberOfLines={2}>{n.body}</Text> : null}
                    </View>
                    {n.read ? null : <View style={[styles.dot, { backgroundColor: t.brand }]} />}
                  </Pressable>
                )
              })}
            </View>
          </View>
        ))
      )}
      <Freshness updatedAt={q.dataUpdatedAt} error={q.data ? q.error : null} onRetry={() => void q.refetch()} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  card: { borderRadius: radius.card, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm + 4, padding: space.md },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  titleLine: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  title: { flex: 1, fontSize: 15, lineHeight: 20 },
  time: { fontSize: 11, lineHeight: 20 },
  body: { fontSize: 13, lineHeight: 18 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
})
