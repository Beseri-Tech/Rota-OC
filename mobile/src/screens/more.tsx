import { useRouter } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'

import { appVersion, WEB_URL } from '@/api/client'
import { useMe } from '@/api/queries'
import type { Department, Duty, Me } from '@/api/types'
import { AGENCY } from '@/agency'
import { confirmSignOut } from '@/confirm-sign-out'
import { useProfile } from '@/api/profile'
import { Icon, type IconName, ListGroup, ListRow, Logo, styles as ui } from '@/components/ui'
import { TEST_BUILD } from '@/screens/cases/gate'
import { lockState, setLockEnabled } from '@/lock'
import { openPushSettings, pushState } from '@/push'
import { appearance, type AppearanceMode, radius, setAppearance, space, useTheme } from '@/theme'
import { initials } from '@/utils/names'

const MODES: { mode: AppearanceMode; label: string; icon: IconName }[] = [
  { mode: 'system', label: 'System', icon: { ios: 'circle.lefthalf.filled', md: 'contrast' } },
  { mode: 'light', label: 'Light', icon: { ios: 'sun.max', md: 'light_mode' } },
  { mode: 'dark', label: 'Dark', icon: { ios: 'moon', md: 'dark_mode' } },
]

const MINT = '#99f6e4'

const ROTA: Record<Duty, string> = { Primary: 'First caller', Second: 'Second caller', Specialist: 'Specialist', Dsa: 'DSA' }
const DEPT: Record<Department, string> = { Omfs: 'OMFS', Paeds: 'Paeds' }
/** The name card's tags: position and grade (from the ETAP profile), rota and department (or the admin role), clinic, hospital. */
const identity = (me: Me) => [
  [me.card?.position, me.card?.grade && `Gred ${me.card.grade}`].filter(Boolean).join(', '),
  me.duty ? `${ROTA[me.duty]}${me.card?.department ? ` · ${DEPT[me.card.department]}` : ''}` : me.role === 'Officer' ? 'On-call officer' : '',
  me.role === 'Officer' ? '' : me.role,
  me.card?.clinicName ?? '',
  me.facility?.name ?? '',
].filter(Boolean)

export function More() {
  const t = useTheme()
  const router = useRouter()
  const me = useMe()
  const { enabled } = lockState.useValue()
  const mode = appearance.useValue()
  const push = pushState.useValue().status
  const profile = useProfile(!!me.data?.personId).data
  const name = me.data?.personName ?? me.data?.email ?? ''

  const contact = () =>
    Alert.alert('Contact us', AGENCY.name, [
      { text: `Email ${AGENCY.email}`, onPress: () => void Linking.openURL(`mailto:${AGENCY.email}`) },
      { text: `Call ${AGENCY.phone}`, onPress: () => void Linking.openURL(`tel:${AGENCY.phone.replace(/\s+/g, '')}`) },
      { text: 'Cancel', style: 'cancel' },
    ])

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page}>
      {me.data ? (
        // Profile in the same teal light as Home's main card.
        <View style={[styles.profile, { backgroundColor: t.heroBg, experimental_backgroundImage: `linear-gradient(to top right, ${t.heroBg}, ${t.heroTo})` }]}>
          <View style={styles.glow} />
          <View style={[styles.avatar, { backgroundColor: MINT }]}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: t.heroBg }}>{initials(name)}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.name, { color: t.onHero }]} numberOfLines={2}>{name}</Text>
            <Text style={[ui.meta, { color: t.onHero, opacity: 0.8 }]} numberOfLines={1}>{me.data.email}</Text>
            <View style={styles.tags}>
              {identity(me.data).map(tag => (
                <View key={tag} style={styles.tag}><Text style={[styles.tagText, { color: t.onHero }]} numberOfLines={1}>{tag}</Text></View>
              ))}
            </View>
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
        <ListRow
          icon={{ ios: 'bell', md: 'notifications' }}
          label="Notifications"
          detail={push === 'granted' ? 'On' : push === 'denied' ? 'Off, open Settings to turn on' : 'Off'}
          onPress={openPushSettings}
        />
        <ListRow icon={{ ios: 'key', md: 'key' }} label="Change password" onPress={() => router.push('/change-password')} />
      </ListGroup>

      <ListGroup title="Requests">
        <ListRow icon={{ ios: 'arrow.left.arrow.right', md: 'swap_horiz' }} label="Swaps" onPress={() => router.push('/(tabs)/(more)/swaps')} />
        <ListRow icon={{ ios: 'doc.text', md: 'description' }} label="Leave requests" onPress={() => router.push('/(tabs)/(more)/leave-requests')} />
      </ListGroup>

      {me.data?.personId ? (
        <ListGroup title="Clinical">
          <ListRow icon={{ ios: 'cross.case', md: 'medical_services' }} label="Case log" onPress={() => router.push('/(tabs)/(more)/cases')} />
          <ListRow icon={{ ios: 'doc.plaintext', md: 'receipt_long' }} label="ETAP claim" onPress={() => router.push('/(tabs)/(more)/etap')} />
          <ListRow icon={{ ios: 'person.text.rectangle', md: 'badge' }} label="ETAP profile" detail={profile ? (profile.verified ? 'Verified' : 'Not verified') : undefined}
            onPress={() => router.push('/(tabs)/(more)/etap-profile')} />
        </ListGroup>
      ) : null}

      <ListGroup title="Support">
        <ListRow icon={{ ios: 'questionmark.circle', md: 'help' }} label="Help" onPress={() => void WebBrowser.openBrowserAsync(`${WEB_URL}/help`)} />
      </ListGroup>

      <ListGroup title="About">
        <ListRow icon={{ ios: 'building.2', md: 'apartment' }} label={AGENCY.name} detail="Owner of this app" />
        <ListRow icon={{ ios: 'hand.raised', md: 'privacy_tip' }} label="Privacy policy" onPress={() => void WebBrowser.openBrowserAsync(`${WEB_URL}/privacy`)} />
        <ListRow icon={{ ios: 'envelope', md: 'mail' }} label="Contact us" onPress={contact} />
        {TEST_BUILD ? <ListRow icon={{ ios: 'network', md: 'wifi' }} label="Connection test" onPress={() => router.push('/(tabs)/(more)/connection-test')} /> : null}
      </ListGroup>

      <ListGroup>
        <ListRow label="Sign out" onPress={confirmSignOut} danger center />
      </ListGroup>

      <View style={{ alignItems: 'center', gap: 2 }}>
        <Logo size={28} />
        <Text style={[ui.meta, { color: t.text3, marginTop: space.xs }]}>Rota-OC {appVersion}</Text>
        <Text style={[ui.meta, { color: t.text3 }]}>Developed by Beseri-Tech</Text>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.xl, gap: space.lg },
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.card, padding: space.page, overflow: 'hidden' },
  glow: { position: 'absolute', top: -80, right: -60, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.07)' },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 18, fontWeight: '700', lineHeight: 23 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2, marginTop: space.xs },
  tag: { borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 3, backgroundColor: 'rgba(255,255,255,0.16)', maxWidth: '100%' },
  tagText: { fontSize: 12, fontWeight: '600' },
  segments: { flexDirection: 'row', borderRadius: radius.control + 4, borderWidth: StyleSheet.hairlineWidth, padding: space.xs, gap: space.xs },
  segment: { flex: 1, minHeight: 52, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center', gap: 2 },
})
