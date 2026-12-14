import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Switch, Text, View } from 'react-native'

import { type CaseInput, DSA_STATUSES, INVESTIGATIONS, type OnCallCase, RACES, REFERRALS, useSaveCase } from '@/api/cases'
import { useMe } from '@/api/queries'
import { Button, Empty, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

import { Chips, Group, Input, Labelled, PickerField, PickOrType } from './fields'
import { deptTone } from './index'
import { addIsoDays, blank, carryOver, type CaseSection, currentShift, requiredFields, duration, minutesBetween, seenDateFor, toBody, toInput } from './logic'
import { sharePassover } from './passover'

const showError = (e: unknown) => Alert.alert('Could not share', e instanceof Error ? e.message : 'Try again.')
const dayWords = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

/** New case (no `editing`) or edit one. Same fields, choices and rules as the web's CaseForm. */
export function CaseForm({ editing }: { editing?: OnCallCase }) {
  const t = useTheme()
  const router = useRouter()
  const me = useMe().data
  const save = useSaveCase(editing?.id)
  const scroll = useRef<ScrollViewInstance>(null)
  const [v, setV] = useState<CaseInput>(() => (editing ? toInput(editing) : blank(currentShift(new Date()))))
  const set = <K extends keyof CaseInput>(k: K, value: CaseInput[K]) => setV(s => ({ ...s, [k]: value }))

  const shift = v.onCallDate ?? v.date
  const nextDay = v.date !== shift
  const minutes = minutesBetween(v.timeStart, v.timeFinish)
  const trauma = v.caseType === 'TRAUMA'
  const fromEd = v.referralSource === 'ED'
  const canRecord = !!editing || !!me?.personId
  const fields = requiredFields(v)
  const missing = fields.filter(f => !f.ok)
  const left = (section: CaseSection) => fields.filter(f => f.section === section && !f.ok).length
  const ready = canRecord && missing.length === 0
  const done = fields.length - missing.length

  const setStart = (start: string) => setV(s => ({ ...s, timeStart: start, date: seenDateFor(s.onCallDate ?? s.date, start) }))

  const submit = () =>
    save.mutate(toBody(v), {
      onSuccess: id => {
        if (editing) { router.back(); return }
        const next = () => { setV(carryOver(v, shift)); scroll.current?.scrollTo({ y: 0, animated: false }) }
        Alert.alert('Case recorded', "The shift, taggers and DSA are kept for your next patient.", [
          { text: 'WhatsApp passover', onPress: () => { next(); sharePassover(id, v).catch(showError) } },
          { text: 'Next patient', onPress: next },
          { text: 'Done', style: 'cancel', onPress: () => router.back() },
        ], { cancelable: false })
      },
    })

  if (!canRecord) return <Empty title="Officers only" hint="Only officers on the rota record on-call cases." />

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView ref={scroll} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <View style={[styles.hero, { backgroundColor: t.heroBg, experimental_backgroundImage: `linear-gradient(to top right, ${t.heroBg}, ${t.heroTo})` }]}>
          <View style={styles.heroTop}>
            <View style={styles.heroIcon}><Icon name={{ ios: 'cross.case.fill', md: 'medical_services' }} color={t.onHero} size={22} /></View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.heroTitle, { color: t.onHero }]}>{editing ? 'Edit case' : 'New case'}</Text>
              <Text style={[ui.meta, styles.heroSub, { color: t.onHero }]}>
                On call {dayWords(shift)}{v.timeStart ? ` · ${v.timeStart}${v.timeFinish ? `–${v.timeFinish}` : ''}` : ''}
              </Text>
            </View>
          </View>
          <View style={styles.track}><View style={[styles.fill, { width: `${(done / fields.length) * 100}%`, backgroundColor: t.onHero }]} /></View>
          <Text style={[ui.meta, styles.heroSub, { color: t.onHero }]}>
            {missing.length ? `${done} of ${fields.length} required done` : 'Everything required is in'}
          </Text>
        </View>

        {save.error ? <Text style={[ui.body, { color: t.error }]} accessibilityRole="alert">{save.error.message}</Text> : null}

        <Group title="Shift" icon={{ ios: 'clock.fill', md: 'schedule' }} tint={{ bg: t.shiftBg, fg: t.shiftText }} left={left('shift')}>
          <Labelled label="On-call date" required>
            <PickerField mode="date" label="On-call date" value={shift}
              onPick={d => setV(s => ({ ...s, onCallDate: d, date: nextDay ? addIsoDays(d, 1) : d }))} />
          </Labelled>
          <Labelled label="Patient seen on" required>
            <Chips required options={['same', 'next']} labels={{ same: dayWords(shift), next: dayWords(addIsoDays(shift, 1)) }}
              value={nextDay ? 'next' : 'same'} onChange={x => set('date', x === 'next' ? addIsoDays(shift, 1) : shift)} />
          </Labelled>
          <View style={styles.pair}>
            <View style={{ flex: 1 }}><Labelled label="Start" required><PickerField mode="time" label="Time start" value={v.timeStart} onPick={setStart} /></Labelled></View>
            <View style={{ flex: 1 }}><Labelled label="Finish" required><PickerField mode="time" label="Time finish" value={v.timeFinish} onPick={x => set('timeFinish', x)} /></Labelled></View>
          </View>
          {minutes ? <Text style={[ui.meta, { color: t.shiftText }]}>Duration {duration(minutes)}</Text> : null}
        </Group>

        <Group title="Officer" icon={{ ios: 'person.fill', md: 'person' }} tint={{ bg: t.prefBg, fg: t.prefText }}>
          <Labelled label="Officer in charge"><Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>{editing ? editing.officer : me?.personName}</Text></Labelled>
          <Labelled label="Taggers">
            <Input value={v.taggers ?? ''} onChangeText={x => set('taggers', x || null)} placeholder="e.g. DR HAFIZ (HO)" maxLength={200} />
          </Labelled>
        </Group>

        <Group title="DSA" icon={{ ios: 'person.2.fill', md: 'groups' }} tint={{ bg: t.confirmedBg, fg: t.confirmedText }} left={left('dsa')}>
          <Labelled label="DSA on call" required>
            <Input value={v.dsaName ?? ''} onChangeText={x => set('dsaName', x || null)} placeholder="DSA's name" maxLength={200} />
          </Labelled>
          <Labelled label="DSA status" required><Chips options={DSA_STATUSES} value={v.dsaStatus} onChange={x => set('dsaStatus', x)} /></Labelled>
        </Group>

        <Group title="Patient" icon={{ ios: 'person.text.rectangle.fill', md: 'badge' }} tint={{ bg: t.leaveBg, fg: t.leaveText }} left={left('patient')}>
          <Labelled label="Department" required><Chips required options={['OMFS', 'PAEDS']} tones={{ OMFS: deptTone(t, 'OMFS'), PAEDS: deptTone(t, 'PAEDS') }} value={v.department} onChange={x => set('department', x)} /></Labelled>
          {!v.department ? <Text style={[ui.meta, { color: t.text2 }]}>Choose the department to fill in the patient.</Text> : (
            <>
              <Labelled label="Source of referral">
                <PickOrType options={REFERRALS} value={v.referralSource} placeholder="Type the source"
                  onChange={x => setV(s => ({ ...s, referralSource: x, edZone: x === 'ED' ? s.edZone : null }))} />
              </Labelled>
              {fromEd ? (
                <Labelled label="ED zone" required>
                  <Chips required options={['GREEN', 'YELLOW', 'RED']} tones={{ GREEN: { bg: t.okBg, fg: t.okText }, YELLOW: { bg: t.warnBg, fg: t.warnText }, RED: { bg: t.leaveBg, fg: t.leaveText } }} value={v.edZone} onChange={x => set('edZone', x as CaseInput['edZone'])} />
                </Labelled>
              ) : null}
              <Labelled label="Spoken to (S/T)"><Input value={v.spokenTo ?? ''} onChangeText={x => set('spokenTo', x || null)} placeholder="e.g. DR RIDWAN" maxLength={200} /></Labelled>
              <Labelled label="Seen by (S/B)"><Input value={v.seenBy ?? ''} onChangeText={x => set('seenBy', x || null)} placeholder="e.g. DR KHONG" maxLength={200} /></Labelled>
              <Labelled label="Patient name" required><Input value={v.patientName} onChangeText={x => set('patientName', x)} maxLength={200} /></Labelled>
              <Labelled label="MyKad / KID / passport / reg no" required><Input value={v.patientIdNo} onChangeText={x => set('patientIdNo', x)} maxLength={40} /></Labelled>
              <Labelled label="U/L (underlying medical condition)"><Input value={v.underlyingCondition ?? ''} onChangeText={x => set('underlyingCondition', x || null)} maxLength={300} multiline /></Labelled>
              <Labelled label="Gender" required><Chips required options={['MALE', 'FEMALE']} value={v.gender || null} onChange={x => set('gender', x ?? '')} /></Labelled>
              <Labelled label="Age"><Input value={v.age ?? ''} onChangeText={x => set('age', x || null)} placeholder="e.g. 16, 8 MONTHS" maxLength={20} /></Labelled>
              <Labelled label="Race"><PickOrType options={RACES} value={v.race} placeholder="Type the race" onChange={x => set('race', x)} /></Labelled>
              <Pressable style={styles.switchRow} onPress={() => set('confidential', !v.confidential)} accessibilityRole="switch" accessibilityState={{ checked: v.confidential }}>
                <Text style={[ui.meta, { color: t.ink, flex: 1 }]}>Confidential patient (the ETAP form leaves out the name and registration number)</Text>
                <Switch value={v.confidential} onValueChange={x => set('confidential', x)} trackColor={{ false: t.line, true: t.brand }} thumbColor="#ffffff" ios_backgroundColor={t.line} />
              </Pressable>
            </>
          )}
        </Group>

        <Group title="Clinical" icon={{ ios: 'stethoscope', md: 'stethoscope' }} tint={{ bg: t.okBg, fg: t.okText }} left={left('clinical')}>
          <Labelled label="Case type" required>
            <Chips required options={['TRAUMA', 'NON-TRAUMA']} tones={{ TRAUMA: { bg: t.leaveBg, fg: t.leaveText }, 'NON-TRAUMA': { bg: t.prefBg, fg: t.prefText } }} value={v.caseType} onChange={x => set('caseType', x as CaseInput['caseType'])} />
          </Labelled>
          {!v.caseType ? <Text style={[ui.meta, { color: t.text2 }]}>Choose the case type to fill in the clinical details.</Text> : (
            <>
              <Text style={[ui.meta, { color: t.text2 }]}>{trauma ? 'Trauma: written as presented with (P/W).' : 'Non-trauma: written as complaint of (C/O).'}</Text>
              <Labelled label={trauma ? 'Presented with (P/W)' : 'Complaint of (C/O)'}>
                <Input value={v.presentation ?? ''} onChangeText={x => set('presentation', x || null)} maxLength={500} multiline lines={2}
                  placeholder={trauma ? 'e.g. ALLEGED MB SKIDDED AROUND 10PM' : 'e.g. SWELLING LEFT CHEEK FOR 3 DAYS'} />
              </Labelled>
              <Labelled label="Investigations (Ix)"><Investigations value={v.investigations} onChange={x => set('investigations', x)} /></Labelled>
              <Labelled label="Diagnosis (Dx)"><Input value={v.diagnosis ?? ''} onChangeText={x => set('diagnosis', x || null)} maxLength={500} multiline lines={4} /></Labelled>
              <Labelled label="Management (Mx)"><Input value={v.management ?? ''} onChangeText={x => set('management', x || null)} maxLength={1000} multiline /></Labelled>
              <Labelled label="Prescription (Rx)"><Input value={v.prescription ?? ''} onChangeText={x => set('prescription', x || null)} maxLength={500} multiline /></Labelled>
              <Labelled label="Plan"><Input value={v.plan ?? ''} onChangeText={x => set('plan', x || null)} maxLength={1000} multiline /></Labelled>
            </>
          )}
        </Group>

      </ScrollView>
      <View style={[styles.bar, { backgroundColor: t.card, borderTopColor: t.line }]}>
        <Text style={[ui.meta, { color: missing.length ? t.text2 : t.okText, flex: 1 }]} numberOfLines={2}>
          {missing.length ? `Still needed: ${missing.map(f => f.label).join(', ')}` : 'Ready to record'}
        </Text>
        <Button title={editing ? 'Save' : 'Record case'} busy={save.isPending} disabled={!ready} onPress={submit} />
      </View>
    </KeyboardAvoidingView>
  )
}

/** Ix: toggle the usual tests, or type another and add it. Stored comma-separated, as the web does. */
function Investigations({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [extra, setExtra] = useState('')
  const picked = value ? value.split(', ') : []
  const toggle = (o: string) => onChange((picked.includes(o) ? picked.filter(x => x !== o) : [...picked, o]).join(', ') || null)
  const add = () => {
    const x = extra.trim().toUpperCase()
    if (x && !picked.includes(x)) onChange([...picked, x].join(', '))
    setExtra('')
  }
  const t = useTheme()
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.chips}>
        {[...INVESTIGATIONS, ...picked.filter(p => !INVESTIGATIONS.includes(p))].map(o => {
          const on = picked.includes(o)
          return (
            <Pressable key={o} onPress={() => toggle(o)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
              style={[styles.chip, { backgroundColor: on ? t.brandSoft : t.surface, borderColor: on ? t.brand : t.line }]}>
              <Text style={[ui.meta, { color: on ? t.brandDark : t.ink, fontWeight: on ? '600' : '400' }]}>{o}</Text>
            </Pressable>
          )
        })}
      </View>
      <Input value={extra} onChangeText={setExtra} placeholder="Another test, then tap Add" maxLength={40} />
      <Pressable onPress={add} accessibilityRole="button" hitSlop={8}><Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>Add</Text></Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: space.page, gap: space.md, paddingBottom: space.xl },
  hero: { borderRadius: radius.card, padding: space.md + 4, gap: space.sm + 4 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  heroIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  heroTitle: { fontSize: 22, fontWeight: '700' },
  heroSub: { opacity: 0.85 },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  pair: { flexDirection: 'row', gap: space.sm + 4, alignItems: 'flex-start' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.page, paddingVertical: space.sm + 4, borderTopWidth: StyleSheet.hairlineWidth },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 40, borderRadius: 999, borderWidth: 1, paddingHorizontal: space.md, justifyContent: 'center' },
})
