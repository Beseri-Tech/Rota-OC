import { formatDistanceToNowStrict } from 'date-fns'
import { useNavigation } from 'expo-router'
import { useLayoutEffect } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'

import { useNotifications, useReadNotifications } from '@/api/queries'
import { Empty, ErrorState, Freshness, type IconName, IconTile, styles as ui } from '@/components/ui'
import { space, type Theme, useTheme } from '@/theme'

type Tone = 'brand' | 'shift' | 'leave' | 'pref' | 'confirmed' | 'ok' | 'muted'

// Kinds from api/Rota.Api/Services/Notifier.cs.
const KINDS: Record<string, { icon: IconName; tone: Tone }> = {
  'published': { icon: { ios: 'megaphone', md: 'campaign' }, tone: 'brand' },
  'review': { icon: { ios: 'doc.text.magnifyingglass', md: 'rate_review' }, tone: 'brand' },
  'shift-changed': { icon: { ios: 'calendar.badge.clock', md: 'event_repeat' }, tone: 'shift' },
  'period-open': { icon: { ios: 'calendar.badge.plus', md: 'edit_calendar' }, tone: 'pref' },
  'swap-request': { icon: { ios: 'arrow.left.arrow.right', md: 'swap_horiz' }, tone: 'pref' },
  'swap-accepted': { icon: { ios: 'checkmark.circle', md: 'check_circle' }, tone: 'ok' },
  'swap-declined': { icon: { ios: 'xmark.circle', md: 'cancel' }, tone: 'leave' },
  'swap-cancelled': { icon: { ios: 'arrow.uturn.backward', md: 'undo' }, tone: 'muted' },
  'confirmed-leave': { icon: { ios: 'beach.umbrella', md: 'beach_access' }, tone: 'leave' },
  'points': { icon: { ios: 'star', md: 'star' }, tone: 'confirmed' },
  'feedback': { icon: { ios: 'bubble.left', md: 'feedback' }, tone: 'muted' },
}
const OTHER = { icon: { ios: 'bell', md: 'notifications' } as IconName, tone: 'muted' as Tone }

const toneColors = (t: Theme, tone: Tone) => ({
  brand: { bg: t.brandSoft, fg: t.brand },
  shift: { bg: t.shiftBg, fg: t.shiftText },
  leave: { bg: t.leaveBg, fg: t.leaveText },
  pref: { bg: t.prefBg, fg: t.prefText },
  confirmed: { bg: t.confirmedBg, fg: t.confirmedText },
  ok: { bg: t.okBg, fg: t.okText },
  muted: { bg: t.surface, fg: t.text2 },
})[tone]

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

  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingBottom: space.lg }}
      data={q.data?.items ?? []}
      keyExtractor={n => String(n.id)}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      ListHeaderComponent={
        <View style={styles.header}>
          <Freshness updatedAt={q.dataUpdatedAt} error={q.data ? q.error : null} onRetry={() => void q.refetch()} />
        </View>
      }
      ListEmptyComponent={q.isLoading ? <Empty title="Loading..." /> : <Empty title="No notifications" hint="Swap requests and rota updates show up here." />}
      ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: t.line }]} />}
      renderItem={({ item }) => {
        const kind = KINDS[item.kind] ?? OTHER
        const c = toneColors(t, kind.tone)
        return (
          <Pressable
            onPress={() => !item.read && readOne.mutate(item.id)}
            accessibilityRole="button"
            accessibilityLabel={`${item.read ? '' : 'Unread. '}${item.title}`}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.surface }]}>
            <IconTile name={kind.icon} bg={c.bg} fg={c.fg} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.titleLine}>
                <Text style={[ui.body, { flex: 1, color: t.ink, fontWeight: item.read ? '400' : '600' }]} numberOfLines={2}>
                  {item.title}
                </Text>
                <Text style={[ui.meta, { color: t.text3 }]}>{formatDistanceToNowStrict(new Date(item.createdAt))}</Text>
              </View>
              {item.body ? <Text style={[ui.meta, { color: t.text2, fontSize: 14 }]} numberOfLines={3}>{item.body}</Text> : null}
            </View>
            <View style={[styles.dot, { backgroundColor: item.read ? 'transparent' : t.brand }]} />
          </Pressable>
        )
      }}
    />
  )
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.md, paddingBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.md },
  titleLine: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 8 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space.md + 40 + space.md },
})
