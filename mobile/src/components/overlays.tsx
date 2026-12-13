import { StyleSheet, Text, View } from 'react-native'

import { lockState, unlock } from '@/lock'
import { confirmSignOut } from '@/confirm-sign-out'
import { space, useTheme } from '@/theme'

import { Button, Logo, styles as ui } from './ui'

/** Full-screen: the lock (with buttons) or just the logo while the app is in the background. */
export function LockOverlay() {
  const t = useTheme()
  const { locked, covered } = lockState.useValue()
  if (!locked && !covered) return null
  return (
    <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: t.appBg }]} accessibilityViewIsModal>
      <Logo size={120} />
      {locked && !covered ? (
        <>
          <Text style={[ui.h2, { color: t.ink }]}>Rota-OC is locked</Text>
          <View style={styles.buttons}>
            <Button title="Unlock" onPress={() => void unlock()} />
            <Button title="Sign out" kind="quiet" onPress={confirmSignOut} />
          </View>
        </>
      ) : null}
    </View>
  )
}

export function UpdateRequired() {
  const t = useTheme()
  return (
    <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: t.appBg }]}>
      <Logo size={120} />
      <Text style={[ui.h2, { color: t.ink }]}>Please update Rota-OC</Text>
      <Text style={[ui.body, { color: t.text2, textAlign: 'center' }]}>
        This version of the app is too old to work with the server. Install the latest version to continue.
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  buttons: { alignSelf: 'stretch', gap: space.sm, marginTop: space.md },
})
