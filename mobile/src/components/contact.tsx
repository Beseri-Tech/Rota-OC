import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'

import { Icon } from '@/components/ui'
import { useTheme } from '@/theme'
import { telUrl, whatsAppUrl } from '@/utils/phone'

const WHATSAPP = '#128C4A' // WhatsApp's green, darkened enough for text on its pale tint.

/**
 * Call and WhatsApp for one officer. `compact` is two small round buttons (cards);
 * otherwise two labelled buttons side by side (the day sheet).
 */
export function ContactButtons({ name, phone, compact }: { name: string; phone: string; compact?: boolean }) {
  const t = useTheme()
  const items = [
    { key: 'call', label: 'Call', a11y: `Call ${name}`, url: telUrl(phone), icon: { ios: 'phone.fill', md: 'call' }, fg: t.okText, bg: t.okBg },
    { key: 'wa', label: 'WhatsApp', a11y: `WhatsApp ${name}`, url: whatsAppUrl(phone), icon: { ios: 'message.fill', md: 'chat' }, fg: WHATSAPP, bg: '#E7F8EE' },
  ] as const
  return (
    <View style={compact ? styles.rowCompact : styles.row}>
      {items.map(i => (
        <Pressable
          key={i.key}
          onPress={() => void Linking.openURL(i.url)}
          accessibilityRole="button"
          accessibilityLabel={i.a11y}
          hitSlop={compact ? 6 : 0}
          style={({ pressed }) => [
            compact ? styles.round : styles.wide,
            { backgroundColor: i.bg, borderColor: i.fg + '33', opacity: pressed ? 0.7 : 1 },
          ]}>
          <Icon name={i.icon} color={i.fg} size={compact ? 15 : 18} />
          {compact ? null : <Text style={[styles.label, { color: i.fg }]}>{i.label}</Text>}
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  rowCompact: { flexDirection: 'row', gap: 8 },
  round: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  wide: { flex: 1, flexDirection: 'row', gap: 8, height: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 15, fontWeight: '600' },
})
