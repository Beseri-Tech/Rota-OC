import { useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useMe } from '@/api/queries'
import { type Swap, useSwaps } from '@/api/swaps'
import { Avatar, Empty, ErrorState, Freshness, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'

import { type Pending, SmallButton, SwapConfirm } from './confirm-sheet'
import { SwapRequestCard } from './home-card'
import { groupSwaps, swapText } from './logic'
import { usePullRefresh } from '@/utils/pull-refresh'

export function Swaps() {
  const t = useTheme()
  const me = useMe()
  const q = useSwaps()
  const pull = usePullRefresh(() => q.refetch())
  const [pending, setPending] = useState<Pending | null>(null)
  const myId = me.data?.personId

  if (!q.data && q.error) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
  if (!q.data) return <Empty title="Loading..." />

  const { waiting, sent, earlier } = groupSwaps(q.data, myId)
  const row = (s: Swap, i: number, actions: Pending['action'][]) => (
    <SwapRow key={s.id} swap={s} myId={myId} t={t} first={i === 0} actions={actions} onAction={action => setPending({ swap: s, action })} />
  )
  const section = (title: string, items: Swap[], actions: Pending['action'][]) => items.length === 0 ? null : (
    <View style={{ gap: space.sm }}>
      <Text style={[ui.label, { color: t.text2 }]} accessibilityRole="header">{title}</Text>
      <View style={[styles.block, { backgroundColor: t.card, borderColor: t.line }]}>{items.map((s, i) => row(s, i, actions))}</View>
    </View>
  )

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl {...pull} tintColor={t.brand} />}>
        {q.data.length === 0 ? (
          <Empty title="No swap requests" hint="While a rota is in review you can ask a colleague to swap: open one of your days on the Rota tab." />
        ) : (
          <>
            {waiting.length > 0 ? (
              <View style={{ gap: space.sm }}>
                {/* Same group and cards as Home's "Needs your action". */}
                <View style={styles.actionHead}>
                  <View style={[styles.actionDot, { backgroundColor: t.urgent }]} />
                  <Text style={[ui.label, { color: t.warnText, fontWeight: '700' }]} accessibilityRole="header">Needs your action</Text>
                </View>
                {waiting.map(s => <SwapRequestCard key={s.id} swap={s} onAction={action => setPending({ swap: s, action })} />)}
              </View>
            ) : null}
            {section('Sent', sent, ['cancel'])}
            {section('Earlier', earlier, [])}
          </>
        )}
        <Freshness updatedAt={q.dataUpdatedAt} error={q.error} onRetry={() => void q.refetch()} />
      </ScrollView>
      <SwapConfirm pending={pending} me={myId} onClose={() => setPending(null)} />
    </>
  )
}

const CHIP = (t: Theme): Record<Swap['status'], { bg: string; fg: string }> => ({
  Pending: { bg: t.warnBg, fg: t.warnText },
  Accepted: { bg: t.okBg, fg: t.okText },
  Declined: { bg: t.leaveBg, fg: t.leaveText },
  Cancelled: { bg: t.surface, fg: t.text2 },
  Expired: { bg: t.surface, fg: t.text2 },
})

function SwapRow({ swap, myId, t, first, actions, onAction }: {
  swap: Swap; myId: string | null | undefined; t: Theme; first: boolean; actions: Pending['action'][]; onAction: (a: Pending['action']) => void
}) {
  const other = swap.fromPersonId === myId ? swap.toName : swap.fromName
  const chip = CHIP(t)[swap.status]
  const label: Record<Pending['action'], string> = { accept: 'Accept', decline: 'Decline', cancel: 'Withdraw' }
  return (
    <View style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line }]}>
      <Avatar name={other} size={40} />
      <View style={{ flex: 1, gap: space.xs }}>
        <Text style={[ui.body, { color: t.ink }]}>{swapText(swap, myId)}</Text>
        <Text style={[ui.meta, { color: t.text2 }]}>{swap.periodName}{swap.note ? ` · "${swap.note}"` : ''}</Text>
        {swap.warnings.map(w => <Text key={w} style={[ui.meta, { color: t.warnText }]}>Heads up: {w}</Text>)}
        {swap.status !== 'Pending' ? (
          <View style={[styles.chip, { backgroundColor: chip.bg }]}><Text style={[ui.meta, { color: chip.fg, fontWeight: '600' }]}>{swap.status}</Text></View>
        ) : null}
        {actions.length > 0 ? (
          <View style={styles.actions}>
            {actions.map(a => <SmallButton key={a} title={label[a]} primary={a === 'accept'} onPress={() => onAction(a)} />)}
          </View>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.xl, gap: space.lg },
  block: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: space.sm + 4, padding: space.md },
  chip: { alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
  actionHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionDot: { width: 8, height: 8, borderRadius: 4 },
})
