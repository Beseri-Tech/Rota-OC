import { useEffect } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { type Swap, type SwapAction, useSwapAction } from '@/api/swaps'
import { Button, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

import { swapText } from './logic'

const COPY: Record<SwapAction, { title: string; confirm: string; note: string }> = {
  accept: { title: 'Accept this swap?', confirm: 'Accept swap', note: 'Both dates change straight away.' },
  decline: { title: 'Decline this swap?', confirm: 'Decline', note: 'Each of you keeps your own date.' },
  cancel: { title: 'Withdraw this request?', confirm: 'Withdraw request', note: 'Nothing changes on the rota.' },
}

export type Pending = { swap: Swap; action: SwapAction }

/** Bottom sheet that confirms Accept / Decline / Withdraw and shows the server's message if it refuses. */
export function SwapConfirm({ pending, me, onClose }: { pending: Pending | null; me: string | null | undefined; onClose: () => void }) {
  const t = useTheme()
  const { bottom } = useSafeAreaInsets()   // room for Android's 3-button bar (0 with gesture navigation)
  const act = useSwapAction()
  const { reset } = act
  useEffect(() => reset(), [pending, reset])   // a fresh sheet starts without the last error

  const copy = pending ? COPY[pending.action] : null
  const go = () => pending && act.mutate({ id: pending.swap.id, action: pending.action }, { onSuccess: onClose })

  return (
    <Modal visible={!!pending} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.backdrop} onPress={act.isPending ? undefined : onClose} accessibilityLabel="Close">
        <Pressable style={[styles.sheet, { backgroundColor: t.card, paddingBottom: styles.sheet.paddingBottom + bottom }]} onPress={() => {}}>
          {pending && copy ? (
            <>
              <Text style={[ui.h2, { color: t.ink }]} accessibilityRole="header">{copy.title}</Text>
              <Text style={[ui.body, { color: t.ink }]}>{swapText(pending.swap, me)}</Text>
              <Text style={[ui.meta, { color: t.text2 }]}>{pending.swap.periodName}. {copy.note}</Text>
              {pending.swap.note ? <Text style={[ui.meta, { color: t.text2 }]}>Note: &quot;{pending.swap.note}&quot;</Text> : null}
              {pending.action === 'accept'
                ? pending.swap.warnings.map(w => <Text key={w} style={[ui.meta, { color: t.warnText }]}>Heads up: {w}</Text>)
                : null}
              {act.error ? <Text style={[ui.meta, { color: t.error }]} accessibilityRole="alert">{act.error.message}</Text> : null}
              <View style={{ gap: space.sm, marginTop: space.sm }}>
                <Button title={copy.confirm} onPress={go} busy={act.isPending} />
                <Button title={act.error ? 'Close' : 'Not now'} onPress={onClose} kind="quiet" disabled={act.isPending} />
              </View>
            </>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

/** Compact pill button for rows and cards. */
export function SmallButton({ title, onPress, primary = false }: { title: string; onPress: () => void; primary?: boolean }) {
  const t = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.small, primary ? { backgroundColor: t.brand, borderColor: t.brand } : { backgroundColor: t.card, borderColor: t.line }, pressed && { opacity: 0.7 }]}>
      <Text style={[ui.meta, { color: primary ? t.onBrand : t.text2, fontWeight: primary ? '700' : '600' }]}>{title}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  small: { minHeight: 44, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md + 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: radius.card + 4, borderTopRightRadius: radius.card + 4, padding: space.page, paddingBottom: space.xl + space.md, gap: space.sm },
})
