import * as LocalAuthentication from 'expo-local-authentication'
import { usePreventScreenCapture } from 'expo-screen-capture'
import * as Updates from 'expo-updates'
import { type ReactNode, useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { Button, Card, styles as ui } from '@/components/ui'
import { lockState, setLockEnabled } from '@/lock'
import { space, useTheme } from '@/theme'

/**
 * Wraps every case and ETAP screen (patient data): blocks screenshots and screen recording while it is on screen, and
 * shows the content only when the phone has a screen lock and Rota-OC's app lock is on.
 */
export function PatientGate({ children, what = 'the case log' }: { children: ReactNode; what?: string }) {
  const t = useTheme()
  const { enabled } = lockState.useValue()
  const [hasLock, setHasLock] = useState<boolean | null>(null)

  useEffect(() => {
    void LocalAuthentication.getEnrolledLevelAsync().then(l => setHasLock(l !== LocalAuthentication.SecurityLevel.NONE))
  }, [enabled])

  if (hasLock === null) return null
  if (!hasLock) {
    return (
      <View style={styles.page}>
        <Card><Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>Set a screen lock on your phone to use {what}</Text></Card>
      </View>
    )
  }
  if (!enabled) {
    return (
      <View style={styles.page}>
        <Card>
          <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>Turn on app lock to use {what}</Text>
          <Text style={[ui.meta, { color: t.text2 }]}>Patient details need Rota-OC to ask for your phone lock when you open it.</Text>
          <Button title="Turn on app lock" onPress={() => void setLockEnabled(true)} />
        </Card>
      </View>
    )
  }
  return <>{TEST_BUILD ? null : <NoCapture />}{children}</>
}

/** Development and preview (pilot) builds allow screenshots for feedback; pilots use test patients. Any other channel,
 * production included, blocks them. */
export const TEST_BUILD = __DEV__ || Updates.channel === 'development' || Updates.channel === 'preview'

function NoCapture() {
  usePreventScreenCapture()
  return null
}

const styles = StyleSheet.create({ page: { flex: 1, padding: space.page } })
