import { useRouter } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'

import { appVersion, signOut, WEB_URL } from '@/api/client'
import { useMe } from '@/api/queries'
import { Icon, type IconName, ListGroup, ListRow, styles as ui } from '@/components/ui'
import { lockState, setLockEnabled } from '@/lock'
import { appearance, type AppearanceMode, radius, setAppearance, space, useTheme } from '@/theme'

const MODES: { mode: AppearanceMode; label: string; icon: IconName }[] = [
  { mode: 'system', label: 'System', icon: { ios: 'circle.lefthalf.filled', md: 'contrast' } },
  { mode: 'light', label: 'Light', icon: { ios: 'sun.max', md: 'light_mode' } },
  { mode: 'dark', label: 'Dark', icon: { ios: 'moon', md: 'dark_mode' } },
]

const initials = (name: string) =>
  name.split(/\s+/).filter(w => w && w[0] === w[0].toUpperCase()).slice(0, 2).map(w => w[0]).join('') || name.charAt(0).toUpperCase() || '?'

export function More() {
  const t = useTheme()
  const router = useRouter()
  const me = useMe()
  const { enabled } = lockState.useValue()
  const mode = appearance.useValue()
  const name = me.data?.personName ?? me.data?.email ?? ''

  const confirmSignOut = () =>
    Alert.alert('Sign out of Rota-OC?', 'Saved data on this phone will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ])

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page}>
      {me.data ? (
        <View style={styles.profile}>
          <View style={[styles.avatar, { backgroundColor: t.brandSoft }]}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: t.brand }}>{initials(name)}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]} numberOfLines={2}>{name}</Text>
            <Text style={[ui.meta, { color: t.text2 }]} numberOfLines={1}>{me.data.email}</Text>
          </View>
        </View>
      ) : null}

      <View style={{ gap: space.sm }}>
        <Text style={[ui.label, { color: t.text2 }]}>Appearance</Text>
        <View style={[styles.segments, { backgroundColor: t.card, borderColor: t.line }]} accessibilityRole="radiogroup">
          {MODES.map(m => {
            const on = m.mode === mode
            return (
              <Pressable
                key={m.mode}
                onPress={() => setAppearance(m.mode)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                style={[styles.segment, on && { backgroundColor: t.brand }]}>
                <Icon name={m.icon} color={on ? t.onBrand : t.text2} size={18} />
                <Text style={[ui.meta, { color: on ? t.onBrand : t.text2, fontWeight: on ? '600' : '400' }]}>{m.label}</Text>
              </Pressable>
            )
          })}
        </View>
      </View>

      <ListGroup title="Security">
        <ListRow
          icon={{ ios: 'lock', md: 'lock' }}
          label="App lock"
          detail="Unlock with your phone lock"
          right={
            <Switch
              value={enabled}
              onValueChange={v => void setLockEnabled(v)}
              trackColor={{ false: t.line, true: t.brand }}
              thumbColor="#ffffff"
              ios_backgroundColor={t.line}
              accessibilityLabel="App lock"
            />
          }
        />
        <ListRow icon={{ ios: 'key', md: 'key' }} label="Change password" onPress={() => router.push('/change-password')} />
      </ListGroup>

      <ListGroup title="Support">
        <ListRow icon={{ ios: 'questionmark.circle', md: 'help' }} label="Help" onPress={() => void WebBrowser.openBrowserAsync(`${WEB_URL}/help`)} />
      </ListGroup>

      <ListGroup>
        <ListRow label="Sign out" onPress={confirmSignOut} danger />
      </ListGroup>

      <View style={{ alignItems: 'center', gap: 2 }}>
        <Text style={[ui.meta, { color: t.text3 }]}>Rota-OC {appVersion}</Text>
        <Text style={[ui.meta, { color: t.text3 }]}>Developed by Beseri-Tech</Text>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.xl, gap: space.lg },
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  segments: { flexDirection: 'row', borderRadius: radius.control + 4, borderWidth: StyleSheet.hairlineWidth, padding: space.xs, gap: space.xs },
  segment: { flex: 1, minHeight: 52, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center', gap: 2 },
})
