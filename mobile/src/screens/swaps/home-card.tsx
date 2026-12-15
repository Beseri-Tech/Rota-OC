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
        <Text style={[styles.title, { color: t.ink }]} numberOfLines={2}>{swap.fromName}</Text>
        <Text style={[ui.meta, { color: t.text2 }]}>{swap.periodName} rota</Text>
      </View>
    </View>
  )
  return (
    <ActionCard label="Swap request · Reply needed" icon={SWAP_ICON}>
      {onOpen ? <Pressable onPress={onOpen} accessibilityRole="button" accessibilityHint="Opens swap requests">{head}</Pressable> : head}
      {/* The exchange: the date I give up, and my new on-call date. */}
      <View style={[styles.dates, { backgroundColor: t.appBg, borderColor: t.line }]} accessible accessibilityLabel={`New on-call date ${dayText(swap.fromDate)}, current shift ${dayText(swap.toDate)}`}>
        <View style={styles.date}>
          <Text style={[styles.dateLabel, { color: t.text3 }]}>CURRENT SHIFT</Text>
          <Text style={[styles.dateValue, { color: t.text2, fontWeight: '600', textDecorationLine: 'line-through' }]}>{dayText(swap.toDate)}</Text>
        </View>
        <View style={[styles.arrow, { backgroundColor: t.card, borderColor: t.line }]}>
          <Icon name={{ ios: 'arrow.right', md: 'arrow_forward' }} color={t.brand} size={14} />
        </View>
        <View style={[styles.date, { alignItems: 'flex-end' }]}>
          <Text style={[styles.dateLabel, { color: t.brand }]}>NEW ON-CALL</Text>
          <Text style={[styles.dateValue, { color: t.ink }]}>{dayText(swap.fromDate)}</Text>
        </View>
      </View>
      {swap.note ? (
        <View style={[styles.quote, { backgroundColor: t.appBg, borderLeftColor: t.line }]}>
          <Text style={[ui.meta, { color: t.text2 }]}><Text style={{ color: t.ink, fontWeight: '600' }}>Note</Text> · {swap.note}</Text>
        </View>
      ) : null}
      {swap.warnings.map(w => <Text key={w} style={[ui.meta, { color: t.warnText }]}>Heads up: {w}</Text>)}
      <View style={styles.actions}>
        <View style={{ flex: 1 }}><SmallButton title="Decline" onPress={() => onAction('decline')} /></View>
        <View style={{ flex: 1 }}><SmallButton title="Accept swap" primary onPress={() => onAction('accept')} /></View>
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
        <ActionCard label={`${waiting.length} swap requests · Reply needed`} icon={SWAP_ICON}>
          <Pressable onPress={toList} accessibilityRole="button" accessibilityHint="Opens swap requests" style={styles.head}>
            <View style={[styles.icon, { backgroundColor: t.warnBg }]}>
              <Icon name={SWAP_ICON} color={t.urgent} size={20} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.title, { color: t.ink }]}>{waiting.length} colleagues waiting for a reply</Text>
              <Text style={[ui.meta, { color: t.text2 }]}>Tap to review the dates and reply to each one.</Text>
            </View>
            <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={20} />
          </Pressable>
        </ActionCard>
      )}
      <SwapConfirm pending={pending} me={myId} onClose={() => setPending(null)} />
    </>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '700' },
  dates: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.card, borderWidth: 1, padding: space.sm + 4 },
  arrow: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  quote: { borderLeftWidth: 3, borderTopRightRadius: 8, borderBottomRightRadius: 8, paddingVertical: space.sm, paddingHorizontal: 10 },
  date: { flex: 1, gap: 2 },
  dateLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  dateValue: { fontSize: 15, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: space.sm },
})
