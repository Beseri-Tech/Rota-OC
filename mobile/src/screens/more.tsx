import { Host, Switch } from '@expo/ui'
import { useRouter } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { appVersion, signOut } from '@/api/client'
import { useMe } from '@/api/queries'
import { Icon, type IconName, ListGroup, ListRow, styles as ui } from '@/components/ui'
import { lockState, setLockEnabled } from '@/lock'
import { appearance, type AppearanceMode, radius, setAppearance, space, useTheme } from '@/theme'

const WEB = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://rota-staging.zogami.uk').replace(/\/+$/, '')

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
            <Text style={[ui.h2, { color: t.brand }]}>{initials(name)}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]} numberOfLines={2}>{name}</Text>
            <Text style={[ui.meta, { color: t.text3 }]} numberOfLines={1}>{me.data.email}</Text>
          </View>
        </View>
      ) : null}

      <View style={{ gap: space.sm }}>
        <Text style={[ui.label, { color: t.text3 }]}>Appearance</Text>
        <View style={[styles.segments, { backgroundColor: t.card }]} accessibilityRole="radiogroup">
          {MODES.map(m => {
            const on = m.mode === mode
            return (
              <Pressable
                key={m.mode}
                onPress={() => setAppearance(m.mode)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                style={[styles.segment, on && { backgroundColor: t.brandSoft }]}>
                <Icon name={m.icon} color={on ? t.brand : t.text3} size={18} />
                <Text style={[ui.meta, { color: on ? t.brand : t.text2, fontWeight: on ? '600' : '400' }]}>{m.label}</Text>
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
            <Host matchContents>
              <Switch value={enabled} onValueChange={v => void setLockEnabled(v)} />
            </Host>
          }
        />
        <ListRow icon={{ ios: 'key', md: 'key' }} label="Change password" onPress={() => router.push('/change-password')} />
      </ListGroup>

      <ListGroup title="Support">
        <ListRow icon={{ ios: 'questionmark.circle', md: 'help' }} label="Help" onPress={() => void WebBrowser.openBrowserAsync(`${WEB}/help`)} />
      </ListGroup>

      <ListGroup>
        <ListRow icon={{ ios: 'rectangle.portrait.and.arrow.right', md: 'logout' }} label="Sign out" onPress={confirmSignOut} danger />
      </ListGroup>

      <View style={{ alignItems: 'center', gap: 2 }}>
        <Text style={[ui.meta, { color: t.text3 }]}>Rota-OC {appVersion}</Text>
        <Text style={[ui.meta, { color: t.text3 }]}>Developed by Beseri-Tech</Text>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { padding: space.md, gap: space.lg, paddingBottom: space.xl },
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.xs },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  segments: { flexDirection: 'row', borderRadius: radius.card, padding: space.xs, gap: space.xs },
  segment: { flex: 1, minHeight: 56, borderRadius: radius.card - space.xs, alignItems: 'center', justifyContent: 'center', gap: 2 },
})
