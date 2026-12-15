import { format, parseISO } from 'date-fns'
import { Pressable, Text, View } from 'react-native'

import { Icon, styles as ui } from '@/components/ui'
import { space, useTheme } from '@/theme'

import { shiftMonth } from './logic'

/** ‹ Dec 2026 ›, for a yyyy-MM month. Shared by the case log and ETAP. */
export function MonthSwitcher({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const t = useTheme()
  const arrow = (n: number, label: string, icon: { ios: 'chevron.left' | 'chevron.right'; md: 'chevron_left' | 'chevron_right' }) => (
    <Pressable onPress={() => onChange(shiftMonth(month, n))} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} color={t.brand} size={22} />
    </Pressable>
  )
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
      {arrow(-1, 'Previous month', { ios: 'chevron.left', md: 'chevron_left' })}
      <Text style={[ui.h2, { color: t.ink }]} accessibilityRole="header">{format(parseISO(`${month}-01`), 'MMM yyyy')}</Text>
      {arrow(1, 'Next month', { ios: 'chevron.right', md: 'chevron_right' })}
    </View>
  )
}
