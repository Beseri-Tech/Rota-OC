import { format, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import FontAwesome from '@expo/vector-icons/FontAwesome'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useCases, useDeleteCase } from '@/api/cases'
import { useMe } from '@/api/queries'
import { Button, Empty, ErrorState, ListGroup, ListRow, styles as ui } from '@/components/ui'
import { space, useTheme } from '@/theme'

import { PatientGate } from './gate'
import { duration, hm } from './logic'
import { sharePassover } from './passover'

/** The case as found in its month's list (there is no single-case endpoint). */
export function useCaseById(id: string, month: string) {
  const me = useMe().data
  const list = useCases(month, !!me?.personId)
  return { list, c: list.data?.find(x => x.id === id) }
}

export function CaseDetail({ id, month }: { id: string; month: string }) {
  return <PatientGate><Detail id={id} month={month} /></PatientGate>
}

function Detail({ id, month }: { id: string; month: string }) {
  const t = useTheme()
  const router = useRouter()
  const { list, c } = useCaseById(id, month)
  const del = useDeleteCase()

  if (!c) return list.error ? <ErrorState message={list.error.message} onRetry={() => void list.refetch()} /> : <Empty title={list.isLoading ? 'Loading...' : 'Case not found'} />

  // Passover, edit and remove: only on the officer's own cases (they recorded it or are its officer in charge).
  const mine = c.canShare
  const share = () => sharePassover(c.id, c).catch(e => Alert.alert('Could not share', e instanceof Error ? e.message : 'Try again.'))
  const remove = () =>
    Alert.alert('Remove this case?', 'It disappears from the log and the ETAP form.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { del.mutate(c.id); router.back() } },
    ])

  const rows: [string, string | null][] = [
    ['Time', `${hm(c.timeStart)}–${hm(c.timeFinish)} · ${duration(c.minutes)}`],
    ['Seen on', format(parseISO(c.date), 'EEE d MMM yyyy')],
    ['Officer', c.officer + (c.taggers ? ` · ${c.taggers}` : '')],
    ['DSA', [c.dsaName, c.dsaStatus].filter(Boolean).join(' · ') || null],
    ['Department', c.department],
    ['Source of referral', [c.referralSource, c.edZone].filter(Boolean).join(' · ') || null],
    ['Spoken to (S/T)', c.spokenTo], ['Seen by (S/B)', c.seenBy],
    ['Patient', c.patientName],
    ['ID number', c.patientIdNo],
    ['U/L (underlying condition)', c.underlyingCondition],
    ['Gender, age, race', [c.gender, c.age, c.race].filter(Boolean).join(', ') || null],
    ['Case type', c.caseType],
    [c.caseType === 'TRAUMA' ? 'Presented with (P/W)' : 'Complaint of (C/O)', c.presentation],
    ['Investigations (Ix)', c.investigations], ['Diagnosis (Dx)', c.diagnosis], ['Management (Mx)', c.management],
    ['Prescription (Rx)', c.prescription], ['Plan', c.plan],
  ]

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page}>
      {mine ? <WhatsAppButton onPress={() => void share()} /> : null}
      {mine && c.canEdit ? <Button title="Edit" kind="quiet" onPress={() => router.push({ pathname: '/(tabs)/(more)/cases/[id]/edit', params: { id: c.id, month } })} /> : null}
      <ListGroup title={`On call ${format(parseISO(c.onCallDate), 'EEE d MMM yyyy')}${c.confidential ? ' · Confidential' : ''}`}>
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <View key={k} style={styles.row} accessible accessibilityLabel={`${k}: ${v}`}>
            <Text style={[ui.meta, { color: t.text2 }]}>{k}</Text>
            <Text style={[ui.body, { color: t.ink }]} selectable>{v}</Text>
          </View>
        ))}
      </ListGroup>
      {mine && c.canEdit ? <ListGroup><ListRow label="Remove case" onPress={remove} danger center /></ListGroup> : null}
    </ScrollView>
  )
}

// WhatsApp's own app-bar green (white text about 5:1; the bright #25D366 is about 2:1), darker when pressed.
const WA_GREEN = '#008069', WA_PRESSED = '#006b58'

function WhatsAppButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="WhatsApp passover" onPress={onPress}
      style={({ pressed }) => [styles.wa, { backgroundColor: pressed ? WA_PRESSED : WA_GREEN }]}>
      <FontAwesome name="whatsapp" size={22} color="#ffffff" />
      <Text style={styles.waText}>WhatsApp passover</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  wa: { minHeight: 50, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.lg },
  waText: { color: '#ffffff', fontSize: 17, fontWeight: '600' },
  page: { padding: space.page, gap: space.md, paddingBottom: space.xl },
  row: { padding: space.md, gap: 2 },
})
