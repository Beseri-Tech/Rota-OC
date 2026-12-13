import FontAwesome from '@expo/vector-icons/FontAwesome'
import { Linking, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native'

import { Icon } from '@/components/ui'
import { useTheme } from '@/theme'
import { telUrl, whatsAppUrl } from '@/utils/phone'

const WHATSAPP = '#128C4A' // WhatsApp's green, darkened enough for text on its pale tint.

/** Call and WhatsApp for one officer, as two labelled buttons side by side (the day sheet). */
export function ContactButtons({ name, phone }: { name: string; phone: string }) {
  const t = useTheme()
  const dark = useColorScheme() === 'dark'
  const brand = t.brand
  return (
    <View style={styles.row}>
      {/* Call is the main action: solid teal. WhatsApp sits beside it, light, in WhatsApp's green. */}
      <Pressable
        onPress={() => void Linking.openURL(telUrl(phone))}
        accessibilityRole="button"
        accessibilityLabel={`Call ${name}`}
        style={({ pressed }) => [styles.wide, { backgroundColor: brand, boxShadow: `0 6px 14px ${brand}40`, opacity: pressed ? 0.85 : 1 }]}>
        <Icon name={{ ios: 'phone', md: 'call' }} color="#FFFFFF" size={18} />
        <Text style={[styles.label, { color: '#FFFFFF' }]}>Call</Text>
      </Pressable>
      <Pressable
        onPress={() => void Linking.openURL(whatsAppUrl(phone))}
        accessibilityRole="button"
        accessibilityLabel={`WhatsApp ${name}`}
        style={({ pressed }) => [styles.wide, { backgroundColor: dark ? '#0F2A1E' : '#EEFBF3', borderColor: dark ? '#1F5A3C' : '#BFEFD3', borderWidth: 1, opacity: pressed ? 0.7 : 1 }]}>
        <FontAwesome name="whatsapp" size={20} color={WHATSAPP} />
        <Text style={[styles.label, { color: WHATSAPP }]}>WhatsApp</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  wide: { flex: 1, flexDirection: 'row', gap: 8, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 16, fontWeight: '600' },
})
