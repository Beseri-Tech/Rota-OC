import { DateTimePicker } from '@expo/ui/community/datetime-picker'
import { format, parseISO } from 'date-fns'
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'

import type { PickedFile } from '@/api/documents'
import { LEAVE_KINDS, type LeaveKind, useSendLeaveRequest } from '@/api/leave-requests'
import { Button, Empty, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

import { rangeWords } from './logic'

const iso = (d: Date) => format(d, 'yyyy-MM-dd')

export function NewLeaveRequest() {
  const t = useTheme()
  const router = useRouter()
  const send = useSendLeaveRequest()
  const [start, setStart] = useState<string | null>(null)
  const [end, setEnd] = useState<string | null>(null)
  const [kind, setKind] = useState<LeaveKind>('Trip')
  const [reason, setReason] = useState('')
  const [sent, setSent] = useState(false)
  const [doc, setDoc] = useState<PickedFile | null>(null)
  const [docError, setDocError] = useState<string | null>(null)

  if (sent) {
    return (
      <View style={[styles.page, { justifyContent: 'center' }]}>
        <Empty title="Request sent" hint="The admin has been told. You will get a notification when they decide." />
        <Button title="Done" onPress={() => router.back()} />
      </View>
    )
  }

  const ready = !!start && !!end && end >= start && reason.trim().length > 0
  const onStart = (d: string) => { setStart(d); if (!end || end < d) setEnd(d) }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Text style={[ui.meta, { color: t.text2 }]}>
          For leave the department has approved or assigned. Include your CR days. Once approved you won&apos;t be put on call on those days.
        </Text>

        <DateField label="First day" value={start} min={todayIso()} onPick={onStart} />
        <DateField label="Last day" value={end} min={start ?? todayIso()} onPick={setEnd} />
        {start && end && end >= start ? <Text style={[ui.meta, { color: t.text2 }]}>{rangeWords(start, end)}</Text> : null}

        <View style={{ gap: space.xs }}>
          <Text style={[ui.meta, { color: t.text2 }]}>Type</Text>
          <View style={styles.kinds}>
            {LEAVE_KINDS.map(k => {
              const on = k.value === kind
              return (
                <Pressable
                  key={k.value}
                  onPress={() => setKind(k.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={[styles.kind, { backgroundColor: on ? t.brandSoft : t.card, borderColor: on ? t.brand : t.line }]}>
                  <Text style={[ui.body, { color: on ? t.brandDark : t.ink, fontWeight: on ? '600' : '400' }]}>{k.label}</Text>
                </Pressable>
              )
            })}
          </View>
        </View>

        <View style={{ gap: space.xs }}>
          <Text style={[ui.meta, { color: t.text2 }]}>Reason</Text>
          <TextInput
            value={reason}
            onChangeText={setReason}
            maxLength={200}
            multiline
            placeholder="e.g. Umrah, approved by HOD"
            placeholderTextColor={t.text3}
            style={[styles.input, { color: t.ink, backgroundColor: t.card, borderColor: t.line }]}
          />
        </View>

        <View style={{ gap: space.xs }}>
          <Text style={[ui.meta, { color: t.text2 }]}>Document (optional)</Text>
          {doc ? (
            <View style={[styles.field, { backgroundColor: t.card, borderColor: t.line }]}>
              <Icon name={{ ios: 'paperclip', md: 'attach_file' }} color={t.brand} size={20} />
              <Text style={[ui.body, { color: t.ink, flex: 1 }]} numberOfLines={1}>{doc.name}</Text>
              <Pressable onPress={() => setDoc(null)} accessibilityRole="button" accessibilityLabel={`Remove ${doc.name}`} hitSlop={10}>
                <Text style={[ui.meta, { color: t.error, fontWeight: '600' }]}>Remove</Text>
              </Pressable>
            </View>
          ) : (
            <Button
              title="Add document"
              kind="quiet"
              onPress={() => Alert.alert('Add document', 'PDF or image, one per request.', [
                { text: 'Take photo', onPress: () => void takePhoto(setDoc, setDocError) },
                { text: 'Choose file', onPress: () => void chooseFile(setDoc, setDocError) },
                { text: 'Cancel', style: 'cancel' },
              ])}
            />
          )}
          {docError ? <Text style={[ui.meta, { color: t.error }]} accessibilityRole="alert">{docError}</Text> : null}
        </View>

        {send.error ? <Text style={[ui.body, { color: t.error }]} accessibilityRole="alert">{send.error.message}</Text> : null}
        <Button
          title="Send request"
          busy={send.isPending}
          disabled={!ready}
          onPress={() => start && end && send.mutate({ startDate: start, endDate: end, kind, reason: reason.trim(), document: doc }, { onSuccess: () => setSent(true) })}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

async function takePhoto(set: (f: PickedFile) => void, fail: (m: string | null) => void) {
  fail(null)
  const perm = await ImagePicker.requestCameraPermissionsAsync()
  if (!perm.granted) return fail('Allow camera access in Settings to take a photo, or choose a file instead.')
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
  const a = r.canceled ? null : r.assets[0]
  if (a) set({ uri: a.uri, name: `leave-${format(new Date(), 'yyyyMMdd-HHmmss')}.jpg`, size: a.fileSize ?? 0 })
}

async function chooseFile(set: (f: PickedFile) => void, fail: (m: string | null) => void) {
  fail(null)
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true })
  const a = r.canceled ? null : r.assets[0]
  if (a) set({ uri: a.uri, name: a.name, size: a.size ?? 0 })
}

/** A row showing the date; tapping opens the native picker (a dialog on Android, an inline calendar on iOS). */
function DateField({ label, value, min, onPick }: { label: string; value: string | null; min: string; onPick: (iso: string) => void }) {
  const t = useTheme()
  const [open, setOpen] = useState(false)
  return (
    <View style={{ gap: space.xs }}>
      <Text style={[ui.meta, { color: t.text2 }]}>{label}</Text>
      <Pressable
        onPress={() => setOpen(o => !o)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? format(parseISO(value), 'EEEE d MMMM yyyy') : 'not chosen'}`}
        style={[styles.field, { backgroundColor: t.card, borderColor: open ? t.brand : t.line }]}>
        <Icon name={{ ios: 'calendar', md: 'calendar_month' }} color={t.brand} size={20} />
        <Text style={[ui.body, { color: value ? t.ink : t.text3, flex: 1 }]}>{value ? format(parseISO(value), 'EEE d MMM yyyy') : 'Choose a date'}</Text>
      </Pressable>
      {open ? (
        <DateTimePicker
          value={value ? parseISO(value) : parseISO(min)}
          minimumDate={parseISO(min)}
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          accentColor={t.brand}
          style={Platform.OS === 'ios' ? { height: 340 } : undefined}
          onChange={(e, d) => { setOpen(false); if (e.type === 'set' && d) onPick(iso(d)) }}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: space.page, gap: space.md },
  field: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 52, borderRadius: radius.control, borderWidth: 1, paddingHorizontal: space.md },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  kind: { minHeight: 44, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: space.md, justifyContent: 'center' },
  input: { minHeight: 80, borderRadius: radius.control, borderWidth: 1, padding: space.md, fontSize: 16, textAlignVertical: 'top' },
  web: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 44 },
})
