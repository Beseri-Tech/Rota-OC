import { useState } from 'react'

import { signIn } from '@/api/client'
import { Field, FormError, FormPage } from '@/components/form'
import { Button } from '@/components/ui'

export function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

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
      <Button title="Sign in" onPress={submit} busy={busy} disabled={!email || !password} />
    </FormPage>
  )
}
