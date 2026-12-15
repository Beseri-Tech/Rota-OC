import { format, parseISO } from 'date-fns'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Icon, type IconName, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

import type { DayState } from './rules'

/** Bottom sheet for one day: Request leave, Prefer on-call, Clear. Only a rule-forbidden action is off, with its reason under it. */
export function DaySheet({ date, subtitle, state, leaveReason, onPick, onClose }: {
  date: string | null; subtitle: string; state: DayState
  /** Why leave can't be requested here (null = it can). */
  leaveReason: string | null
  onPick: (s: DayState) => void; onClose: () => void
}) {
  const t = useTheme()
  const { bottom } = useSafeAreaInsets()   // room for Android's 3-button bar (0 with gesture navigation)
  const row = (label: string, icon: IconName, target: DayState, reason: string | null, selected: boolean, color: string) => (
    <Pressable
      key={label}
      onPress={() => { onPick(target); onClose() }}
      disabled={!!reason}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={reason ?? undefined}
      accessibilityState={{ disabled: !!reason, selected }}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? t.surface : 'transparent', opacity: reason ? 0.6 : 1 }]}>
      <Icon name={icon} color={reason ? t.text3 : color} size={22} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[ui.body, { color: reason ? t.text3 : t.ink, fontWeight: '600' }]}>{label}</Text>
        {reason ? <Text style={[ui.meta, { color: t.error }]}>{reason}</Text> : null}
      </View>
      {selected ? <Icon name={{ ios: 'checkmark', md: 'check' }} color={t.brand} size={20} /> : null}
    </Pressable>
  )
  return (
    <Modal visible={!!date} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close">
        <Pressable style={[styles.sheet, { backgroundColor: t.card, paddingBottom: styles.sheet.paddingBottom + bottom }]} onPress={() => {}}>
          {date ? (
            <View style={{ paddingHorizontal: space.page, paddingBottom: space.sm, gap: 2 }}>
              <Text style={[ui.h2, { color: t.ink }]}>{format(parseISO(date), 'EEEE d MMMM')}</Text>
              <Text style={[ui.meta, { color: t.text2 }]}>{subtitle}</Text>
            </View>
          ) : null}
          {row('Request leave', { ios: 'beach.umbrella', md: 'beach_access' }, 'leave', leaveReason, state === 'leave', t.leaveText)}
          {row('Prefer on-call', { ios: 'star', md: 'star' }, 'preferred', null, state === 'preferred', t.prefText)}
          {row('Clear', { ios: 'xmark.circle', md: 'cancel' }, null, null, false, t.text2)}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: radius.card + 4, borderTopRightRadius: radius.card + 4, paddingTop: space.lg, paddingBottom: space.xl + space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.page, paddingVertical: space.sm },
})
