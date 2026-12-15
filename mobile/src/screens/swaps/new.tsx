import { useRouter } from 'expo-router'
import { useState } from 'react'
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { useMe, useRota } from '@/api/queries'
import { useRequestSwap } from '@/api/swaps'
import { Avatar, Button, Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
import { Field } from '@/components/form'
import { radius, space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

import { canAskForSwap, dayText, swapChoices } from './logic'

/** Ask for a swap: you offer `date` (yours) and pick the colleague's date you'd like instead (POST /api/swaps). */
export function NewSwap({ date, periodId }: { date: string; periodId: string }) {
  const t = useTheme()
  const router = useRouter()
  const me = useMe()
  const rota = useRota(periodId)
  const send = useRequestSwap()
  const [toDate, setToDate] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const today = todayIso()
  const myId = me.data?.personId

  if (send.data) {
    return (
      <View style={[styles.done, { backgroundColor: t.appBg }]}>
        <View style={[styles.doneIcon, { backgroundColor: t.okBg }]}><Icon name={{ ios: 'checkmark', md: 'check' }} color={t.okText} size={30} /></View>
        <Text style={[ui.h2, { color: t.ink }]}>Request sent</Text>
        <Text style={[ui.body, { color: t.text2, textAlign: 'center' }]}>
          {send.data.toName} has your {dayText(send.data.fromDate)} to consider. You&apos;ll be notified when they answer; nothing changes until they accept.
        </Text>
        <Button title="Done" onPress={() => router.dismissAll()} />
      </View>
    )
  }
  if (!rota.data) {
    return rota.error ? <ErrorState message={rota.error.message} onRetry={() => void rota.refetch()} /> : <Empty title="Loading..." />
  }
  if (!myId || !canAskForSwap(rota.data, date, today)) {
    const deadline = rota.data.period.swapDeadline
    return (
      <Empty
        title="Swaps aren't open for this day"
        hint={!rota.data.inReview ? 'Swaps are possible only while the rota is in review.' : deadline && today > deadline ? `Swaps closed on ${dayText(deadline)}. Ask the admin to change it.` : 'This day has already passed.'}
      />
    )
  }

  const choices = swapChoices(rota.data, myId, today)
  const deadline = rota.data.period.swapDeadline

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.appBg }} behavior="padding">
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Text style={[ui.body, { color: t.ink }]}>
          Offer your <Text style={{ fontWeight: '600' }}>{dayText(date)}</Text> and pick the date you&apos;d like instead. That officer
          gets your day; nothing changes until they accept.{deadline ? ` Swaps close after ${dayText(deadline)}.` : ''}
        </Text>

        <View style={{ gap: space.sm }}>
          <Text style={[ui.label, { color: t.text2 }]} accessibilityRole="header">Their date</Text>
          {choices.length === 0 ? <Text style={[ui.body, { color: t.text2 }]}>No one else is on call in the days left.</Text> : (
            <View style={[styles.block, { backgroundColor: t.card, borderColor: t.line }]}>
              {choices.map((d, i) => {
                const on = d.date === toDate
                return (
                  <Pressable
                    key={d.date}
                    onPress={() => setToDate(d.date)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    style={({ pressed }) => [styles.option, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line }, { backgroundColor: on ? t.brandSoft : pressed ? t.surface : 'transparent' }]}>
                    <Avatar name={d.personName ?? '?'} size={36} />
                    <View style={{ flex: 1 }}>
                      <Text style={[ui.body, { color: t.ink, fontWeight: on ? '600' : '400' }]}>{dayText(d.date)}{d.holidayName ? ` · ${d.holidayName}` : d.isWeekendHoliday ? ' · weekend' : ''}</Text>
                      <Text style={[ui.meta, { color: t.text2 }]}>{d.personName}</Text>
                    </View>
                    {on ? <Icon name={{ ios: 'checkmark', md: 'check' }} color={t.brand} size={20} /> : null}
                  </Pressable>
                )
              })}
            </View>
          )}
        </View>

        <Field label="Message (optional)" value={note} onChangeText={setNote} maxLength={200} multiline placeholder="e.g. family event that weekend" />
        {send.error ? <Text style={[ui.meta, { color: t.error }]} accessibilityRole="alert">{send.error.message}</Text> : null}
        <Button
          title="Send request"
          busy={send.isPending}
          disabled={!toDate}
          onPress={() => send.mutate({ runId: rota.data.runId, fromDate: date, toDate: toDate!, note: note.trim() || null })}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.xl, gap: space.lg },
  block: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 56, paddingHorizontal: space.md, paddingVertical: space.sm },
  done: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  doneIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
})
