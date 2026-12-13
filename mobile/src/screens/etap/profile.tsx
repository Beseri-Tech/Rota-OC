import { format, parseISO } from 'date-fns'
import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'

import { ApiError } from '@/api/client'
import { useMe } from '@/api/queries'
import {
  biometricName, dropBiometricKey, type EtapProfile as Profile, fieldErrors, hasBiometricKey, newBiometricKey, type ProfileInput, readBiometricKey,
  storeBiometricKey, useProfile, useSaveProfile, useVerifyProfile,
} from '@/api/profile'
import { Button, Card, Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

import { Group, Input, Labelled, PickerField } from '../cases/fields'
import { PatientGate } from '../cases/gate'

export function EtapProfile() {
  return <PatientGate what="your ETAP profile"><ProfileScreen /></PatientGate>
}

/** The form's text values: the distance is typed as text, everything else maps straight onto ProfileInput. */
type Draft = Omit<ProfileInput, 'jarakKm'> & { jarakKm: string }
const toDraft = (p: ProfileInput): Draft => ({ ...p, jarakKm: p.jarakKm?.toString() ?? '' })
const toInput = (d: Draft): ProfileInput => ({ ...d, jarakKm: d.jarakKm.trim() === '' ? null : Number(d.jarakKm.replace(',', '.')) })

const LABEL: Record<string, string> = {
  fullName: 'Nama penuh', icNo: 'No. kad pengenalan', jawatan: 'Jawatan', gred: 'Gred jawatan', unitTempatBertugas: 'Unit / tempat bertugas',
  alamatRumah: 'Alamat rumah', jarakKm: 'Jarak (km)', noGaji: 'No. gaji', noTelefonBimbit: 'No. telefon bimbit', noAkaunBank: 'No. akaun bank',
  namaCawanganBank: 'Nama & cawangan bank',
}

function ProfileScreen() {
  const me = useMe().data
  const profile = useProfile(!!me?.personId)
  if (me && !me.personId) return <Empty title="Officers only" hint="Only officers on the rota have an ETAP profile." />
  if (profile.error && !profile.data) return <ErrorState message={profile.error.message} onRetry={() => void profile.refetch()} />
  if (!profile.data) return <Text style={[ui.meta, { textAlign: 'center', padding: space.lg }]}>Loading...</Text>
  return <ProfileForm profile={profile.data} />
}

function ProfileForm({ profile }: { profile: Profile }) {
  const t = useTheme()
  const save = useSaveProfile()
  const [v, setV] = useState<Draft>(() => toDraft(profile))
  // The specialist date only applies to specialists: off (and empty) unless they tick the box.
  const [pakar, setPakar] = useState(!!profile.tarikhPewartaanPakar)
  const set = <K extends keyof Draft>(k: K, value: Draft[K]) => setV(s => ({ ...s, [k]: value }))
  const text = (k: keyof Draft) => (v[k] as string | null) ?? ''
  const dirty = JSON.stringify(v) !== JSON.stringify(toDraft(profile))
  const errors = fieldErrors(save.error)
  const left = (keys: (keyof Draft)[]) => keys.filter(k => !text(k).trim() || (k === 'jarakKm' && Number.isNaN(Number(text(k).replace(',', '.'))))).length
  const field = (k: keyof Draft, label: string, extra?: { required?: boolean; placeholder?: string; max?: number; multiline?: boolean; numeric?: boolean }) => (
    <Labelled label={label} required={extra?.required ?? true}>
      <Input value={text(k)} onChangeText={x => set(k, (x || null) as never)} placeholder={extra?.placeholder} maxLength={extra?.max ?? 200}
        multiline={extra?.multiline} keyboardType={extra?.numeric ? 'numeric' : 'default'} />
      {errors[k] ? <Text style={[ui.meta, { color: t.error }]} accessibilityRole="alert">{errors[k]}</Text> : null}
    </Labelled>
  )
  const onSave = () => save.mutate(toInput(v), { onSuccess: p => { setV(toDraft(p)); setPakar(!!p.tarikhPewartaanPakar) } })

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {profile.verified ? (
          <Card style={{ backgroundColor: t.okBg }}>
            <Text style={[ui.body, { color: t.okText, fontWeight: '600' }]}>
              Verified{profile.verifiedAt ? ` on ${format(parseISO(profile.verifiedAt), 'd MMM yyyy')}` : ''}
            </Text>
            <Text style={[ui.meta, { color: t.okText }]}>You can use ETAP. Changing anything here needs a new verification.</Text>
          </Card>
        ) : (
          <Card style={{ backgroundColor: t.warnBg }}>
            <Text style={[ui.body, { color: t.warnText, fontWeight: '600' }]}>Not verified</Text>
            <Text style={[ui.meta, { color: t.warnText }]}>
              {profile.missing.length > 0
                ? `Still needed: ${profile.missing.map(m => LABEL[m] ?? m).join(', ')}. Fill them in and save, then verify.`
                : 'Check the details and verify them to use ETAP.'}
            </Text>
          </Card>
        )}

        {save.error && Object.keys(errors).length === 0 ? <Text style={[ui.body, { color: t.error }]} accessibilityRole="alert">{save.error.message}</Text> : null}

        <Group title="Personal" icon={{ ios: 'person.fill', md: 'person' }} tint={{ bg: t.prefBg, fg: t.prefText }}
          left={left(['fullName', 'icNo', 'alamatRumah', 'jarakKm'])}>
          {field('fullName', 'Nama penuh (as in IC)')}
          {field('icNo', 'No. kad pengenalan', { placeholder: '900101-09-1234', max: 20, numeric: true })}
          {field('alamatRumah', 'Alamat rumah', { max: 400, multiline: true })}
          {field('jarakKm', 'Jarak (km), home to workplace', { max: 6, numeric: true })}
        </Group>

        <Group title="Work" icon={{ ios: 'briefcase.fill', md: 'work' }} tint={{ bg: t.shiftBg, fg: t.shiftText }}
          left={left(['jawatan', 'gred', 'unitTempatBertugas', 'noGaji']) + (pakar && !v.tarikhPewartaanPakar ? 1 : 0)}>
          {field('jawatan', 'Jawatan', { placeholder: 'PEGAWAI PERGIGIAN', max: 100 })}
          {field('gred', 'Gred jawatan', { placeholder: 'UD10', max: 20 })}
          {field('unitTempatBertugas', 'Unit / tempat bertugas', { max: 300 })}
          {field('noGaji', 'No. gaji', { max: 30 })}
          <View style={styles.switchRow}>
            <Text style={[ui.meta, { color: t.ink, flex: 1 }]}>I am a specialist (pakar): specialist rates apply</Text>
            <Switch value={pakar} onValueChange={on => { setPakar(on); if (!on) set('tarikhPewartaanPakar', null) }}
              trackColor={{ false: t.line, true: t.brand }} thumbColor="#ffffff" ios_backgroundColor={t.line} />
          </View>
          {pakar ? (
            <Labelled label="Tarikh pewartaan pakar" required>
              <PickerField mode="date" label="Tarikh pewartaan pakar" value={v.tarikhPewartaanPakar ?? ''} onPick={d => set('tarikhPewartaanPakar', d)} />
            </Labelled>
          ) : null}
        </Group>

        <Group title="Contact" icon={{ ios: 'phone.fill', md: 'call' }} tint={{ bg: t.confirmedBg, fg: t.confirmedText }} left={left(['noTelefonBimbit'])}>
          {field('noTelefonBimbit', 'No. telefon bimbit', { max: 32, numeric: true })}
          {field('noTelefonPejabat', 'No. telefon & samb. (pejabat)', { required: false, max: 40, numeric: true })}
          <Labelled label="E-mel (sign-in)">
            <View style={[styles.readonly, { backgroundColor: t.surface }]}><Text style={[ui.body, { color: t.text2 }]}>{profile.email ?? ''}</Text></View>
          </Labelled>
        </Group>

        <Group title="Bank" icon={{ ios: 'building.columns.fill', md: 'account_balance' }} tint={{ bg: t.leaveBg, fg: t.leaveText }}
          left={left(['noAkaunBank', 'namaCawanganBank'])}>
          {field('noAkaunBank', 'No. akaun bank', { max: 30, numeric: true })}
          {field('namaCawanganBank', 'Nama & cawangan bank', { placeholder: 'MAYBANK KANGAR', max: 150 })}
        </Group>

        <Button title="Save" busy={save.isPending} disabled={!dirty} onPress={onSave} />
        <Text style={[ui.meta, { color: t.text3, textAlign: 'center' }]}>Only you can see these details.</Text>

        {!profile.verified ? <VerifySection ready={!dirty && profile.missing.length === 0} dirty={dirty} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

function VerifySection({ ready, dirty }: { ready: boolean; dirty: boolean }) {
  const t = useTheme()
  const verify = useVerifyProfile()
  const [confirm, setConfirm] = useState(false)
  const [password, setPassword] = useState('')
  const [bio, setBio] = useState<string | null>(null)   // "Fingerprint" / "Face ID" when the phone has biometrics
  const [hasKey, setHasKey] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => { void biometricName().then(setBio); void hasBiometricKey().then(setHasKey) }, [])
  const useBio = !!bio && hasKey
  const enabled = ready && confirm

  const withKey = async () => {
    setNote(null)
    let key: string | null
    try { key = await readBiometricKey() } catch {
      await dropBiometricKey(); setHasKey(false); setNote('Could not use your fingerprint. Use your password this time.'); return
    }
    if (!key) return   // cancelled
    verify.mutate({ confirm: true, biometricKey: key }, {
      onError: e => { if (e instanceof ApiError && fieldErrors(e).biometricKey) { void dropBiometricKey(); setHasKey(false) } },
    })
  }
  const withPassword = () => {
    setNote(null)
    const key = bio ? newBiometricKey() : undefined
    verify.mutate({ confirm: true, password, biometricKey: key }, {
      onSuccess: () => { setPassword(''); if (key) void storeBiometricKey(key).then(() => setHasKey(true), () => {}) },
    })
  }

  return (
    <Card>
      <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>Verify your details</Text>
      {dirty ? <Text style={[ui.meta, { color: t.warnText }]}>Save your changes first.</Text> : null}
      <View style={styles.switchRow}>
        <Text style={[ui.meta, { color: t.ink, flex: 1 }]}>These details are mine and correct.</Text>
        <Switch value={confirm} onValueChange={setConfirm} trackColor={{ false: t.line, true: t.brand }} thumbColor="#ffffff" ios_backgroundColor={t.line} />
      </View>
      {useBio ? (
        <Button title={`Verify with ${bio === 'Face ID' ? 'Face ID' : 'fingerprint'}`} busy={verify.isPending} disabled={!enabled} onPress={() => void withKey()} />
      ) : (
        <>
          <Labelled label="Your password">
            <TextInput value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password"
              placeholderTextColor={t.text3} style={[styles.input, { color: t.ink, backgroundColor: t.appBg, borderColor: t.line }]} />
          </Labelled>
          <Button title="Verify" busy={verify.isPending} disabled={!enabled || !password} onPress={withPassword} />
          {bio ? <Text style={[ui.meta, { color: t.text2 }]}>Next time you can verify with your {bio === 'Face ID' ? 'Face ID' : 'fingerprint'}.</Text> : null}
        </>
      )}
      {note ? <Text style={[ui.meta, { color: t.warnText }]}>{note}</Text> : null}
      {verify.error ? <Text style={[ui.meta, { color: t.error }]} accessibilityRole="alert">{verify.error.message}</Text> : null}
      <View style={styles.lock}><Icon name={{ ios: 'lock.fill', md: 'lock' }} color={t.text3} size={14} /><Text style={[ui.meta, { color: t.text3 }]}>Changing anything later needs a new verification.</Text></View>
    </Card>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.md, paddingBottom: space.xl },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  readonly: { minHeight: 48, borderRadius: radius.control, paddingHorizontal: space.md, justifyContent: 'center' },
  input: { minHeight: 48, borderRadius: radius.control, borderWidth: 1, paddingHorizontal: space.md, fontSize: 16 },
  lock: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
})
