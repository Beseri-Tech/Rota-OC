import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { useMe } from '@/api/queries'
import { useSwaps } from '@/api/swaps'
import { Avatar, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

import { type Pending, SmallButton, SwapConfirm } from './confirm-sheet'
import { dayText, groupSwaps } from './logic'

/** Home: swap requests waiting for you. One request gets Accept / Decline here; several link to the Swaps screen. */
export function SwapCard() {
  const t = useTheme()
  const router = useRouter()
  const myId = useMe().data?.personId
  const swaps = useSwaps(!!myId)
  const [pending, setPending] = useState<Pending | null>(null)
  const { waiting } = groupSwaps(swaps.data ?? [], myId)
  if (waiting.length === 0) return null

  const one = waiting.length === 1 ? waiting[0] : null
  const toList = () => router.navigate('/(tabs)/(more)/swaps')
  return (
    <>
      <View style={[styles.card, { backgroundColor: t.card, borderColor: t.line }]}>
        <Pressable onPress={toList} accessibilityRole="button" accessibilityHint="Opens swap requests" style={styles.head}>
          {one ? <Avatar name={one.fromName} size={40} /> : (
            <View style={[styles.icon, { backgroundColor: t.brandSoft }]}>
              <Icon name={{ ios: 'arrow.left.arrow.right', md: 'swap_horiz' }} color={t.brand} size={20} />
            </View>
          )}
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.title, { color: t.ink }]}>{one ? `${one.fromName} asks to swap` : `${waiting.length} swap requests`}</Text>
            <Text style={[ui.meta, { color: t.text2 }]}>{one ? `Your ${dayText(one.toDate)} for their ${dayText(one.fromDate)}` : 'Waiting for your answer'}</Text>
          </View>
          {one ? null : <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />}
        </Pressable>
        {one ? (
          <View style={styles.actions}>
            <SmallButton title="Accept" primary onPress={() => setPending({ swap: one, action: 'accept' })} />
            <SmallButton title="Decline" onPress={() => setPending({ swap: one, action: 'decline' })} />
          </View>
        ) : null}
      </View>
      <SwapConfirm pending={pending} me={myId} onClose={() => setPending(null)} />
    </>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.md, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: space.sm },
})
