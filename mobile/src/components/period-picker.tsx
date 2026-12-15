import { format, parseISO } from 'date-fns'
import { useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import type { Period } from '@/api/types'
import { Icon, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'

/** How a period reads at a glance: current (green), in review or not open yet (amber), upcoming (teal), past or closed (grey). */
export type PeriodTone = 'current' | 'review' | 'upcoming' | 'past'
export interface PeriodStatus { label: string; tone: PeriodTone }

const toneColors = (t: Theme, tone: PeriodTone) => ({
  current: { bg: t.okBg, fg: t.okText },
  review: { bg: t.warnBg, fg: t.warnText },
  upcoming: { bg: t.brandSoft, fg: t.brand },
  past: { bg: t.surface, fg: t.text2 },
})[tone]

function StatusChip({ s }: { s: PeriodStatus }) {
  const t = useTheme()
  const c = toneColors(t, s.tone)
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }]}>
      <View style={[styles.chipDot, { backgroundColor: c.fg }]} />
      <Text style={[styles.chipText, { color: c.fg }]} numberOfLines={1}>{s.label}</Text>
    </View>
  )
}

/** The period button: always shown, opens a list of periods. `label` names what the periods are ("Rota period"). */
export function PeriodPicker({ periods, current, onPick, label, status, hint }: {
  periods: Period[]; current: Period; onPick: (id: string) => void
  label: string; status: (p: Period) => PeriodStatus; hint?: string
}) {
  const t = useTheme()
  const { bottom } = useSafeAreaInsets()   // room for Android's 3-button bar (0 with gesture navigation)
  const [open, setOpen] = useState(false)
  const now = status(current)
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current.name}, ${now.label}. Change period`}
        style={({ pressed }) => [styles.picker, { backgroundColor: t.card, borderColor: pressed ? t.brand : t.line }]}>
        <Icon name={{ ios: 'calendar', md: 'calendar_month' }} color={t.brand} size={20} />
        <View style={{ flex: 1 }}>
          <Text style={[ui.meta, { color: t.text2 }]}>{label}</Text>
          <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]} numberOfLines={1}>{current.name}</Text>
        </View>
        <StatusChip s={now} />
        <Icon name={{ ios: 'chevron.down', md: 'expand_more' }} color={t.brand} size={22} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent navigationBarTranslucent>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close">
          <Pressable style={[styles.sheet, { backgroundColor: t.card, paddingBottom: styles.sheet.paddingBottom + bottom }]} onPress={() => {}}>
            <Text style={[ui.h2, { color: t.ink, paddingHorizontal: space.page, paddingBottom: space.sm }]}>Choose a period</Text>
            {periods.map(p => {
              const on = p.id === current.id
              return (
                <Pressable
                  key={p.id}
                  onPress={() => { onPick(p.id); setOpen(false) }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={({ pressed }) => [styles.option, { backgroundColor: pressed ? t.surface : on ? t.brandSoft : 'transparent' }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[ui.body, { color: t.ink, fontWeight: on ? '600' : '400' }]}>{p.name}</Text>
                    <Text style={[ui.meta, { color: t.text2 }]}>
                      {format(parseISO(p.startDate), 'd MMM yyyy')} – {format(parseISO(p.endDate), 'd MMM yyyy')}
                    </Text>
                  </View>
                  <StatusChip s={status(p)} />
                  {on ? <Icon name={{ ios: 'checkmark', md: 'check' }} color={t.brand} size={20} /> : null}
                </Pressable>
              )
            })}
            {hint && periods.length === 1 ? (
              <Text style={[ui.meta, { color: t.text2, paddingHorizontal: space.page, paddingTop: space.sm }]}>{hint}</Text>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  picker: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 60, borderRadius: radius.card, borderWidth: 1, paddingHorizontal: space.md },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  chipDot: { width: 6, height: 6, borderRadius: 3 },
  chipText: { fontSize: 12, fontWeight: '600' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: radius.card + 4, borderTopRightRadius: radius.card + 4, paddingTop: space.lg, paddingBottom: space.xl + space.md },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.page, paddingVertical: space.sm },
})
