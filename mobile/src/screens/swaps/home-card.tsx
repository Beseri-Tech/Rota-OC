import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { useMe } from '@/api/queries'
import { useSwaps } from '@/api/swaps'
import { ActionCard, Avatar, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

import { type Pending, SmallButton, SwapConfirm } from './confirm-sheet'
import { dayText, groupSwaps } from './logic'

/** Swap requests waiting for my reply (Home's action group shows itself only when there are some). */
export function useWaitingSwaps() {
  const myId = useMe().data?.personId
  const swaps = useSwaps(!!myId)
  return groupSwaps(swaps.data ?? [], myId).waiting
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
      <ActionCard label={one ? 'Swap request · reply needed' : `${waiting.length} swap requests · reply needed`} icon={{ ios: 'arrow.left.arrow.right', md: 'swap_horiz' }}>
        <Pressable onPress={toList} accessibilityRole="button" accessibilityHint="Opens swap requests" style={styles.head}>
          {one ? <Avatar name={one.fromName} size={40} /> : (
            <View style={[styles.icon, { backgroundColor: t.brandSoft }]}>
              <Icon name={{ ios: 'arrow.left.arrow.right', md: 'swap_horiz' }} color={t.brand} size={20} />
            </View>
          )}
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.title, { color: t.ink }]}>{one ? `Swap request from ${one.fromName}` : 'Waiting for your answer'}</Text>
            {one ? null : <Text style={[ui.meta, { color: t.text2 }]}>Open the list to reply to each one.</Text>}
          </View>
          {one ? null : <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />}
        </Pressable>
        {one ? (
          <>
            {/* The exchange: the date I give up, and my new on-call date. */}
            <View style={[styles.dates, { backgroundColor: t.appBg }]} accessible accessibilityLabel={`New on-call date ${dayText(one.fromDate)}, currently ${dayText(one.toDate)}`}>
              <View style={styles.date}>
                <Text style={[styles.dateLabel, { color: t.text2 }]}>Currently</Text>
                <Text style={[styles.dateValue, { color: t.text2, textDecorationLine: 'line-through' }]}>{dayText(one.toDate)}</Text>
              </View>
              <Icon name={{ ios: 'arrow.right', md: 'arrow_forward' }} color={t.brand} size={18} />
              <View style={styles.date}>
                <Text style={[styles.dateLabel, { color: t.brand }]}>New on-call date</Text>
                <Text style={[styles.dateValue, { color: t.ink }]}>{dayText(one.fromDate)}</Text>
              </View>
            </View>
            <View style={styles.actions}>
              <View style={{ flex: 1 }}><SmallButton title="Accept" primary onPress={() => setPending({ swap: one, action: 'accept' })} /></View>
              <View style={{ flex: 1 }}><SmallButton title="Decline" onPress={() => setPending({ swap: one, action: 'decline' })} /></View>
            </View>
          </>
        ) : null}
      </ActionCard>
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
