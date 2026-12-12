import { useState } from 'react'

import { changePassword, signOut } from '@/api/client'
import { useMe } from '@/api/queries'
import { Field, FormError, FormPage } from '@/components/form'
import { Button } from '@/components/ui'

/** Used both for a temporary password (forced, from the root guard) and from More. `onDone` closes it when pushed. */
export function ChangePassword({ onDone }: { onDone?: () => void }) {
  const me = useMe()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (!me.data?.email) { setError('Could not load your account. Check your connection and try again.'); return }
    setBusy(true)
    setError(null)
    try {
      await changePassword(me.data.email, current, next)
      onDone?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the password.')
    }
    setBusy(false)
  }

  return (
    <FormPage title="Change password">
      <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
      <Field label="New password" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" />
      <FormError message={error} />
      <Button title="Change password" onPress={submit} busy={busy} disabled={!current || !next} />
      {onDone ? null : <Button title="Sign out" kind="quiet" onPress={() => void signOut()} />}
    </FormPage>
  )
}
