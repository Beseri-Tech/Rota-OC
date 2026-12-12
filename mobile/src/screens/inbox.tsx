import { formatDistanceToNow } from 'date-fns'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { useNavigation } from 'expo-router'
import { useLayoutEffect } from 'react'

import { useNotifications, useReadNotifications } from '@/api/queries'
import { Empty, ErrorState, Freshness, styles as ui } from '@/components/ui'
import { space, useTheme } from '@/theme'

export function Inbox() {
  const t = useTheme()
  const q = useNotifications()
  const { readOne, readAll } = useReadNotifications()
  const navigation = useNavigation()
  const unread = q.data?.unread ?? 0

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable disabled={unread === 0} onPress={() => readAll.mutate()} hitSlop={12} accessibilityRole="button">
          <Text style={[ui.body, { color: unread ? t.brand : t.text3 }]}>Mark all read</Text>
        </Pressable>
      ),
    })
  }, [navigation, unread, readAll, t])

  if (!q.data && q.error) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />

  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      data={q.data?.items ?? []}
      keyExtractor={n => String(n.id)}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      ListHeaderComponent={<View style={{ paddingHorizontal: space.md }}><Freshness updatedAt={q.dataUpdatedAt} error={q.data ? q.error : null} onRetry={() => void q.refetch()} /></View>}
      ListEmptyComponent={q.isLoading ? <Empty title="Loading..." /> : <Empty title="No notifications" hint="Swap requests and rota updates show up here." />}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => !item.read && readOne.mutate(item.id)}
          accessibilityRole="button"
          style={[styles.row, { borderColor: t.line, backgroundColor: item.read ? 'transparent' : t.card }]}>
          <Text style={[ui.body, { color: t.ink, fontWeight: item.read ? '400' : '600' }]}>{item.title}</Text>
          {item.body ? <Text style={[ui.body, { color: t.text2 }]}>{item.body}</Text> : null}
          <Text style={[ui.meta, { color: t.text3 }]}>{formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}</Text>
        </Pressable>
      )}
    />
  )
}

const styles = StyleSheet.create({
  row: { padding: space.md, gap: space.xs, borderBottomWidth: StyleSheet.hairlineWidth },
})
