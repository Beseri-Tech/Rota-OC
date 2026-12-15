import { useEffect, useState } from 'react'
import { Text } from 'react-native'

import { signIn } from '@/api/client'
import { Field, FormError, FormPage } from '@/components/form'
import { Button, styles as ui } from '@/components/ui'
import { useTheme } from '@/theme'

export function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [slow, setSlow] = useState(false)
  const t = useTheme()

  // At peak the password check queues on the server (tens of seconds): say so instead of looking stuck.
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => setSlow(true), 10_000)
    return () => { clearTimeout(timer); setSlow(false) }
  }, [busy])

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await signIn(email.trim(), password)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not sign in.')
      setBusy(false)
    }
  }

  return (
    <FormPage title="Sign in to Rota-OC">
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email"
        keyboardType="email-address" textContentType="username" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password"
        textContentType="password" onSubmitEditing={submit} />
      <FormError message={error} />
      {slow ? <Text accessibilityLiveRegion="polite" style={[ui.meta, { color: t.text2, textAlign: 'center' }]}>Still signing in, the server is busy. This can take up to a minute.</Text> : null}
      <Button title="Sign in" onPress={submit} busy={busy} disabled={!email || !password} />
    </FormPage>
  )
}
