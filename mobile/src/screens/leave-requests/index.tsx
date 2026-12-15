import { useRouter } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { documentViewUrl } from '@/api/documents'
import { kindLabel, type LeaveRequestRange, type LeaveRequestStatus, useCancelLeaveRange, useMyLeaveRequests } from '@/api/leave-requests'
import { Button, Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'

import { useRequestRoutes } from './card'
import { groupRequests, rangeWords } from './logic'
import { usePullRefresh } from '@/utils/pull-refresh'

function chip(t: Theme, s: LeaveRequestStatus) {
  switch (s) {
    case 'Pending': return { bg: t.warnBg, fg: t.warnText, label: 'Pending' }
    case 'Approved': return { bg: t.okBg, fg: t.okText, label: 'Approved' }
    case 'Rejected': return { bg: t.leaveBg, fg: t.leaveText, label: 'Rejected' }
    case 'Cancelled': return { bg: t.surface, fg: t.text2, label: 'Withdrawn' }
    default: return { bg: t.surface, fg: t.text2, label: 'Removed' }
  }
}

export function LeaveRequests() {
  const t = useTheme()
  const router = useRouter()
  const routes = useRequestRoutes()
  const list = useMyLeaveRequests()
  const pull = usePullRefresh(() => list.refetch())
  const [withdraw, setWithdraw] = useState<LeaveRequestRange | null>(null)

  if (!list.data && list.error) return <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />
  if (!list.data) return <Text style={[ui.meta, styles.loading, { color: t.text2 }]}>Loading...</Text>

  const groups = groupRequests(list.data)
  const add = <Button title="New leave request" onPress={() => router.push(routes.add)} />

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl {...pull} tintColor={t.brand} />}>
        {groups.length === 0 ? (
          <>
            <Empty title="No leave requests yet" hint="Ask for a trip, CR days or relief duty. The admin approves or rejects each one." />
            {add}
          </>
        ) : (
          <>
            {add}
            {groups.map(g => (
              <View key={g.title} style={{ gap: space.xs }}>
                <Text style={[ui.label, { color: t.text2 }]}>{g.title}</Text>
                <View style={[ui.group, { backgroundColor: t.card, borderColor: t.line }]}>
                  {g.rows.map((r, i) => (
                    <View key={r.id}>
                      {i > 0 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.line }} /> : null}
                      <Row r={r} onWithdraw={() => setWithdraw(r)} />
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>
      <WithdrawSheet range={withdraw} onClose={() => setWithdraw(null)} />
    </>
  )
}

function Row({ r, onWithdraw }: { r: LeaveRequestRange; onWithdraw: () => void }) {
  const t = useTheme()
  const c = chip(t, r.status)
  const words = rangeWords(r.startDate, r.endDate)
  return (
    <View style={styles.row} accessible accessibilityLabel={`${words}, ${kindLabel(r.kind)}, ${r.reason}, ${c.label}`}>
      <View style={styles.top}>
        <Text style={[ui.body, { color: t.ink, fontWeight: '600', flex: 1 }]}>{words}</Text>
        <View style={[styles.chip, { backgroundColor: c.bg }]}>
          <Text style={[ui.meta, { color: c.fg, fontWeight: '600' }]}>{c.label}</Text>
        </View>
      </View>
      <Text style={[ui.meta, { color: t.text2 }]}>
        {r.addedByAdmin ? `${kindLabel(r.kind)} · ${r.reason} · added by the admin` : `${kindLabel(r.kind)} · ${r.reason}`}
      </Text>
      {r.documentName ? (
        <Pressable
          style={styles.doc}
          accessibilityRole="link"
          accessibilityLabel={`Open document ${r.documentName}`}
          onPress={() => { if (r.documentId) void documentViewUrl(r.documentId).then(u => WebBrowser.openBrowserAsync(u)).catch(() => {}) }}>
          <Icon name={{ ios: 'paperclip', md: 'attach_file' }} color={t.text2} size={14} />
          <Text style={[ui.meta, { color: t.text2, flex: 1 }]} numberOfLines={1}>{r.documentName}</Text>
        </Pressable>
      ) : null}
      {r.decisionNote && (r.status === 'Rejected' || r.status === 'Approved') ? (
        <View style={[styles.note, { backgroundColor: r.status === 'Rejected' ? t.leaveBg : t.surface }]}>
          <Text style={[ui.meta, { color: r.status === 'Rejected' ? t.leaveText : t.text2 }]}>
            {r.status === 'Rejected' ? 'Reason: ' : 'Note: '}{r.decisionNote}
          </Text>
        </View>
      ) : null}
      {r.status === 'Pending' ? (
        <Pressable onPress={onWithdraw} accessibilityRole="button" accessibilityLabel={`Withdraw request for ${words}`} hitSlop={8} style={styles.withdraw}>
          <Text style={[ui.meta, { color: t.error, fontWeight: '600' }]}>Withdraw</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

function WithdrawSheet({ range, onClose }: { range: LeaveRequestRange | null; onClose: () => void }) {
  const t = useTheme()
  const { bottom } = useSafeAreaInsets()   // room for Android's 3-button bar (0 with gesture navigation)
  const cancel = useCancelLeaveRange()
  const close = () => onClose()
  return (
    <Modal visible={!!range} transparent animationType="fade" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close">
        <Pressable style={[styles.sheet, { backgroundColor: t.card, paddingBottom: styles.sheet.paddingBottom + bottom }]} onPress={() => {}}>
          <Text style={[ui.h2, { color: t.ink }]}>Withdraw this request?</Text>
          {range ? <Text style={[ui.body, { color: t.text2 }]}>{rangeWords(range.startDate, range.endDate)} will no longer be waiting for the admin.</Text> : null}
          <View style={styles.actions}>
            <View style={{ flex: 1 }}><Button title="Keep" kind="quiet" onPress={close} /></View>
            <View style={{ flex: 1 }}>
              <Button title="Withdraw" onPress={() => { if (range) cancel.mutate(range.id); close() }} />
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.md, paddingBottom: space.xl },
  loading: { padding: space.page },
  row: { padding: space.md, gap: space.xs + 2 },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chip: { borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 2 },
  doc: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 40 },
  note: { borderRadius: radius.control, padding: space.sm + 2 },
  withdraw: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: radius.card + 4, borderTopRightRadius: radius.card + 4, padding: space.page, paddingBottom: space.xl + space.md, gap: space.md },
  actions: { flexDirection: 'row', gap: space.md },
})
