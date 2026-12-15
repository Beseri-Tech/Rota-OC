import { useRouter, useSegments } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { kindLabel, useMyLeaveRequests } from '@/api/leave-requests'
import { Button, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

import { rangeWords } from './logic'

/** Routes for the tab this screen sits in (My Leave or More), so Back returns to it. */
export function useRequestRoutes() {
  const tab = (useSegments() as string[]).includes('(leave)') ? '(leave)' : '(more)'
  return { list: `/(tabs)/${tab}/leave-requests` as const, add: `/(tabs)/${tab}/leave-requests-new` as const }
}

/** My Leave's leave requests: what's pending or coming up, a New request button and a link to all of them. */
export function LeaveRequestsCard() {
  const t = useTheme()
  const router = useRouter()
  const routes = useRequestRoutes()
  const list = useMyLeaveRequests()
  const today = todayIso()
  const live = (list.data ?? [])
    .filter(r => r.status === 'Pending' || (r.status === 'Approved' && r.endDate >= today))
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
  const pending = live.filter(r => r.status === 'Pending').length

  return (
    <View style={[ui.group, styles.card, { backgroundColor: t.card, borderColor: t.line }]}>
      <Pressable onPress={() => router.push(routes.list)} accessibilityRole="link" accessibilityLabel="All leave requests" style={styles.head}>
        <View style={[styles.tile, { backgroundColor: t.prefBg }]}><Icon name={{ ios: 'doc.text', md: 'description' }} color={t.prefText} size={18} /></View>
        <View style={{ flex: 1 }}>
          <Text style={[ui.body, { color: t.ink, fontWeight: '700' }]}>Leave requests</Text>
          <Text style={[ui.meta, { color: t.text2 }]}>
            {pending ? `${pending} waiting for the admin` : 'Trip, CR days or relief duty'}
          </Text>
        </View>
        <Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>All</Text>
        <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.brand} size={16} />
      </Pressable>
      {live.slice(0, 3).map(r => {
        const ok = r.status === 'Approved'
        return (
          <View key={r.id} style={[styles.item, { borderTopColor: t.line }]}>
            <View style={{ flex: 1 }}>
              <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]} numberOfLines={1}>{rangeWords(r.startDate, r.endDate)}</Text>
              <Text style={[ui.meta, { color: t.text2 }]} numberOfLines={1}>{kindLabel(r.kind)} · {r.reason}</Text>
            </View>
            <View style={[styles.pill, { backgroundColor: ok ? t.okBg : t.warnBg }]}>
              <Text style={[styles.pillText, { color: ok ? t.okText : t.warnText }]}>{ok ? 'Approved' : 'Pending'}</Text>
            </View>
          </View>
        )
      })}
      {live.length > 3 ? <Text style={[ui.meta, { color: t.text2 }]}>and {live.length - 3} more</Text> : null}
      <Button title="+  New leave request" kind="quiet" onPress={() => router.push(routes.add)} />
    </View>
  )
}

const styles = StyleSheet.create({
  card: { padding: space.md, gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  tile: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  pill: { borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 3 },
  pillText: { fontSize: 12, fontWeight: '600' },
})
