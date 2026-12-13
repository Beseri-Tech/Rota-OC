import { format, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { type OnCallCase, useCases } from '@/api/cases'
import { useMe } from '@/api/queries'
import { Button, Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

import { PatientGate } from './gate'
import { duration, groupByShift, hm } from './logic'
import { MonthSwitcher } from './month-switcher'
import { usePullRefresh } from '@/utils/pull-refresh'

export function CaseLog() {
  return <PatientGate><Log /></PatientGate>
}

function Log() {
  const t = useTheme()
  const router = useRouter()
  const me = useMe().data
  const [month, setMonth] = useState(todayIso().slice(0, 7))
  const list = useCases(month, me?.personId)
  const pull = usePullRefresh(() => list.refetch())
  const add = <Button title="+  New case" onPress={() => router.push('/(tabs)/(more)/cases/new')} />

  if (me && !me.personId) return <Empty title="Officers only" hint="Only officers on the rota record on-call cases." />
  if (!list.data && list.error) return <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />

  const groups = groupByShift(list.data ?? [])
  const total = (list.data ?? []).reduce((n, c) => n + c.minutes, 0)

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl {...pull} tintColor={t.brand} />}>
      {add}
      <MonthSwitcher month={month} onChange={setMonth} />
      {!list.data ? <Text style={[ui.meta, { color: t.text2, textAlign: 'center' }]}>Loading...</Text> : groups.length === 0 ? (
        <Empty title="No cases this month" hint="Cases you record while on call appear here." />
      ) : (
        <>
          <Text style={[ui.meta, { color: t.text2, textAlign: 'center' }]}>
            {list.data.length} case{list.data.length === 1 ? '' : 's'}, {duration(total)} in total
          </Text>
          {groups.map(g => (
            <View key={g.date} style={{ gap: space.xs }}>
              <Text style={[ui.label, { color: t.text2 }]}>On call {format(parseISO(g.date), 'EEE d MMM')}</Text>
              <View style={[ui.group, { backgroundColor: t.card, borderColor: t.line }]}>
                {g.rows.map((c, i) => (
                  <View key={c.id}>
                    {i > 0 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.line }} /> : null}
                    <Row c={c} onPress={() => router.push({ pathname: '/(tabs)/(more)/cases/[id]', params: { id: c.id, month } })} />
                  </View>
                ))}
              </View>
            </View>
          ))}
        </>
      )}
    </ScrollView>
  )
}

function Row({ c, onPress }: { c: OnCallCase; onPress: () => void }) {
  const t = useTheme()
  const chips = [c.department, c.referralSource].filter(Boolean) as string[]
  const line = [c.patientName, c.gender === 'MALE' ? 'M' : c.gender === 'FEMALE' ? 'F' : null, c.age].filter(Boolean).join(' · ')
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.surface }]}>
      <View style={{ flex: 1, gap: space.xs }}>
        <Text style={[ui.meta, { color: t.text2 }]}>{hm(c.timeStart)}–{hm(c.timeFinish)} · {duration(c.minutes)}</Text>
        <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]} numberOfLines={1}>{line}</Text>
        <View style={styles.chips}>
          {chips.map(x => (
            <View key={x} style={[styles.chip, { backgroundColor: t.brandSoft }]}>
              <Text style={[ui.meta, { color: t.brandDark, fontWeight: '600' }]}>{x}</Text>
            </View>
          ))}
          {c.confidential ? <View style={[styles.chip, { backgroundColor: t.leaveBg }]}><Text style={[ui.meta, { color: t.leaveText, fontWeight: '600' }]}>Confidential</Text></View> : null}
        </View>
      </View>
      <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.md, paddingBottom: space.xl },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 },
  chip: { borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 2 },
})
