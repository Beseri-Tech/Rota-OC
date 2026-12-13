import FontAwesome from '@expo/vector-icons/FontAwesome'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'

import { Icon } from '@/components/ui'
import { useTheme } from '@/theme'
import { telUrl, whatsAppUrl } from '@/utils/phone'

const WHATSAPP = '#128C4A' // WhatsApp's green, darkened enough for text on its pale tint.

/** Call and WhatsApp for one officer, as two labelled buttons side by side (the day sheet). */
export function ContactButtons({ name, phone }: { name: string; phone: string }) {
  const t = useTheme()
  const button = (label: string, a11y: string, url: string, fg: string, bg: string, icon: React.ReactNode) => (
    <Pressable
      onPress={() => void Linking.openURL(url)}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => [styles.wide, { backgroundColor: bg, borderColor: fg + '33', opacity: pressed ? 0.7 : 1 }]}>
      {icon}
      <Text style={[styles.label, { color: fg }]}>{label}</Text>
    </Pressable>
  )
  return (
    <View style={styles.row}>
      {button('Call', `Call ${name}`, telUrl(phone), t.okText, t.okBg, <Icon name={{ ios: 'phone.fill', md: 'call' }} color={t.okText} size={18} />)}
      {button('WhatsApp', `WhatsApp ${name}`, whatsAppUrl(phone), WHATSAPP, '#E7F8EE', <FontAwesome name="whatsapp" size={20} color={WHATSAPP} />)}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  wide: { flex: 1, flexDirection: 'row', gap: 8, height: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 15, fontWeight: '600' },
})
