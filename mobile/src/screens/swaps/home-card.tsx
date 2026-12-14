import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { useMe } from '@/api/queries'
import { type Swap, useSwaps } from '@/api/swaps'
import { ActionCard, Avatar, Icon, type IconName, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

import { type Pending, SmallButton, SwapConfirm } from './confirm-sheet'
import { dayText, groupSwaps } from './logic'

const SWAP_ICON: IconName = { ios: 'arrow.left.arrow.right', md: 'swap_horiz' }

/** Swap requests waiting for my reply (Home's action group shows itself only when there are some). */
export function useWaitingSwaps() {
  const myId = useMe().data?.personId
  const swaps = useSwaps(!!myId)
  return groupSwaps(swaps.data ?? [], myId).waiting
}

/** One swap request waiting for my reply, on Home and in Swaps: who asks, the exchange, Accept / Decline. */
export function SwapRequestCard({ swap, onAction, onOpen }: { swap: Swap; onAction: (a: Pending['action']) => void; onOpen?: () => void }) {
  const t = useTheme()
  const head = (
    <View style={styles.head}>
      <Avatar name={swap.fromName} size={40} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.title, { color: t.ink }]}>Swap request from {swap.fromName}</Text>
        <Text style={[ui.meta, { color: t.text2 }]}>{swap.periodName}</Text>
      </View>
    </View>
  )
  return (
    <ActionCard label="Swap request · reply needed" icon={SWAP_ICON}>
      {onOpen ? <Pressable onPress={onOpen} accessibilityRole="button" accessibilityHint="Opens swap requests">{head}</Pressable> : head}
      {/* The exchange: the date I give up, and my new on-call date. */}
      <View style={[styles.dates, { backgroundColor: t.appBg }]} accessible accessibilityLabel={`New on-call date ${dayText(swap.fromDate)}, currently ${dayText(swap.toDate)}`}>
        <View style={styles.date}>
          <Text style={[styles.dateLabel, { color: t.text2 }]}>Currently</Text>
          <Text style={[styles.dateValue, { color: t.text2, textDecorationLine: 'line-through' }]}>{dayText(swap.toDate)}</Text>
        </View>
        <Icon name={{ ios: 'arrow.right', md: 'arrow_forward' }} color={t.brand} size={18} />
        <View style={styles.date}>
          <Text style={[styles.dateLabel, { color: t.brand }]}>New on-call date</Text>
          <Text style={[styles.dateValue, { color: t.ink }]}>{dayText(swap.fromDate)}</Text>
        </View>
      </View>
      {swap.note ? <Text style={[ui.meta, { color: t.text2 }]}>{`Note from ${swap.fromName}: "${swap.note}"`}</Text> : null}
      {swap.warnings.map(w => <Text key={w} style={[ui.meta, { color: t.warnText }]}>Heads up: {w}</Text>)}
      <View style={styles.actions}>
        <View style={{ flex: 1 }}><SmallButton title="Accept" primary onPress={() => onAction('accept')} /></View>
        <View style={{ flex: 1 }}><SmallButton title="Decline" onPress={() => onAction('decline')} /></View>
      </View>
    </ActionCard>
  )
}

/** Home: swap requests waiting for you. One request gets Accept / Decline here; several link to the Swaps screen. */
export function SwapCard() {
  const t = useTheme()
  const router = useRouter()
  const myId = useMe().data?.personId
  const waiting = useWaitingSwaps()
  const [pending, setPending] = useState<Pending | null>(null)
  if (waiting.length === 0) return null

  const one = waiting.length === 1 ? waiting[0] : null
  const toList = () => router.navigate('/(tabs)/(more)/swaps')
  return (
    <>
      {one ? <SwapRequestCard swap={one} onOpen={toList} onAction={action => setPending({ swap: one, action })} /> : (
        <ActionCard label={`${waiting.length} swap requests · reply needed`} icon={SWAP_ICON}>
          <Pressable onPress={toList} accessibilityRole="button" accessibilityHint="Opens swap requests" style={styles.head}>
            <View style={[styles.icon, { backgroundColor: t.warnBg }]}>
              <Icon name={SWAP_ICON} color={t.urgent} size={20} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.title, { color: t.ink }]}>Waiting for your answer</Text>
              <Text style={[ui.meta, { color: t.text2 }]}>Open the list to reply to each one.</Text>
            </View>
            <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />
          </Pressable>
        </ActionCard>
      )}
      <SwapConfirm pending={pending} me={myId} onClose={() => setPending(null)} />
    </>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '600' },
  dates: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.card - 4, padding: space.sm + 4 },
  date: { flex: 1, gap: 2 },
  dateLabel: { fontSize: 12, fontWeight: '600' },
  dateValue: { fontSize: 16, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: space.sm },
})
