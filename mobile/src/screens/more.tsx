import { Host, Switch } from '@expo/ui'
import { useRouter } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { appVersion, signOut } from '@/api/client'
import { useMe } from '@/api/queries'
import { Card, styles as ui } from '@/components/ui'
import { lockState, setLockEnabled } from '@/lock'
import { space, useTheme } from '@/theme'

const WEB = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://rota-staging.zogami.uk').replace(/\/+$/, '')

export function More() {
  const t = useTheme()
  const router = useRouter()
  const me = useMe()
  const { enabled } = lockState.useValue()

  const row = (label: string, onPress: () => void, color = t.ink) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.row}>
      <Text style={[ui.body, { color }]}>{label}</Text>
    </Pressable>
  )

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page}>
      {me.data ? (
        <Card>
          <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>{me.data.personName ?? me.data.email}</Text>
          <Text style={[ui.meta, { color: t.text3 }]}>{me.data.email}</Text>
        </Card>
      ) : null}

      <Card style={{ gap: 0 }}>
        {row('Help', () => void WebBrowser.openBrowserAsync(`${WEB}/help`))}
        {row('Change password', () => router.push('/change-password'))}
        <View style={[styles.row, { justifyContent: 'space-between' }]}>
          <View style={{ flex: 1 }}>
            <Text style={[ui.body, { color: t.ink }]}>App lock</Text>
            <Text style={[ui.meta, { color: t.text3 }]}>Ask for the phone lock when you open Rota-OC</Text>
          </View>
          <Host matchContents>
            <Switch value={enabled} onValueChange={v => void setLockEnabled(v)} />
          </Host>
        </View>
        {row('Sign out', () =>
          Alert.alert('Sign out of Rota-OC?', 'Saved data on this phone will be removed.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
          ]), t.error)}
      </Card>

      <View style={{ alignItems: 'center', gap: space.xs }}>
        <Text style={[ui.meta, { color: t.text3 }]}>Rota-OC {appVersion}</Text>
        <Text style={[ui.meta, { color: t.text3 }]}>Developed by Beseri-Tech</Text>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { padding: space.md, gap: space.lg },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm },
})
