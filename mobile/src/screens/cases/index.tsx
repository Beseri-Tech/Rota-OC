import { format, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { type ReactNode, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { type OnCallCase, useCases } from '@/api/cases'
import { useMe } from '@/api/queries'
import { Button, Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

import { Chips, Input } from './fields'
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
  const [q, setQ] = useState('')
  const [type, setType] = useState<string | null>(null)
  const [dept, setDept] = useState<string | null>(null)
  const list = useCases(month, !!me?.personId)
  const pull = usePullRefresh(() => list.refetch())
  const add = <Button title="+  New case" onPress={() => router.push('/(tabs)/(more)/cases/new')} />

  if (me && !me.personId) return <Empty title="Officers only" hint="Only officers on the rota record on-call cases." />
  if (!list.data && list.error) return <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />

  const loaded = list.data ?? []
  const depts = [...new Set(loaded.map(c => c.department).filter((d): d is string => !!d))].sort()
  // Simple filter, all on the phone: patient name or registration (ID) number, officer name, case type, department.
  const words = q.trim().toUpperCase()
  const all = loaded.filter(c => (!words || [c.patientName, c.officer].some(x => x.toUpperCase().includes(words))
    || c.patientIdNo.includes(words.replace(/[\s-]/g, '')))   // ID numbers are saved without dashes
    && (!type || c.caseType === type) && (!dept || c.department === dept))
  const filtering = !!(words || type || dept)
  const mine = all.filter(c => c.canShare)
  const others = all.filter(c => !c.canShare)
  const total = mine.reduce((n, c) => n + c.minutes, 0)
  const open = (c: OnCallCase) => router.push({ pathname: '/(tabs)/(more)/cases/[id]', params: { id: c.id, month } })

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl {...pull} tintColor={t.brand} />}>
      {add}
      <MonthSwitcher month={month} onChange={setMonth} />
      {loaded.length ? (
        <View style={{ gap: space.sm }}>
          <Input value={q} onChangeText={setQ} placeholder="Patient, registration no. or officer" upper={false} />
          <Chips options={['TRAUMA', 'NON-TRAUMA']} labels={{ TRAUMA: 'Trauma', 'NON-TRAUMA': 'Non-trauma' }} value={type} onChange={setType} />
          {depts.length > 1 ? <Chips options={depts} value={dept} onChange={setDept} /> : null}
        </View>
      ) : null}
      {!list.data ? <Text style={[ui.meta, { color: t.text2, textAlign: 'center' }]}>Loading...</Text> : all.length === 0 ? (
        filtering ? <Empty title="No matching cases" hint="Change the search or the filters." />
          : <Empty title="No cases this month" hint="Cases recorded while on call appear here." />
      ) : (
        <>
          <Section title="My cases" hint={mine.length ? `${mine.length} case${mine.length === 1 ? '' : 's'}, ${duration(total)} in total` : undefined}>
            {mine.length ? <Days cases={mine} onOpen={open} /> : <Text style={[ui.meta, { color: t.text2 }]}>None recorded this month.</Text>}
          </Section>
          {others.length ? (
            <Section title="Other officers" hint={`${others.length} case${others.length === 1 ? '' : 's'}`}>
              <Days cases={others} onOpen={open} officer />
            </Section>
          ) : null}
        </>
      )}
    </ScrollView>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const t = useTheme()
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.sectionHead}>
        <Text style={[ui.body, { color: t.ink, fontWeight: '700', fontSize: 17 }]} accessibilityRole="header">{title}</Text>
        {hint ? <Text style={[ui.meta, { color: t.text2 }]}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  )
}

/** Cases grouped by on-call date, newest first; officer: show whose case it is on each row. */
function Days({ cases, onOpen, officer = false }: { cases: OnCallCase[]; onOpen: (c: OnCallCase) => void; officer?: boolean }) {
  const t = useTheme()
  return groupByShift(cases).map(g => (
    <View key={g.date} style={{ gap: space.xs }}>
      <Text style={[ui.label, { color: t.text2 }]}>On call {format(parseISO(g.date), 'EEE d MMM')}</Text>
      <View style={[ui.group, { backgroundColor: t.card, borderColor: t.line }]}>
        {g.rows.map((c, i) => (
          <View key={c.id}>
            {i > 0 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.line }} /> : null}
            <Row c={c} officer={officer} onPress={() => onOpen(c)} />
          </View>
        ))}
      </View>
    </View>
  ))
}

function Row({ c, onPress, officer }: { c: OnCallCase; onPress: () => void; officer: boolean }) {
  const t = useTheme()
  const chips = [c.department, c.referralSource].filter(Boolean) as string[]
  const line = [c.patientName, c.gender === 'MALE' ? 'M' : c.gender === 'FEMALE' ? 'F' : null, c.age].filter(Boolean).join(' · ')
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.surface }]}>
      <View style={{ flex: 1, gap: space.xs }}>
        <Text style={[ui.meta, { color: t.text2 }]}>{hm(c.timeStart)}–{hm(c.timeFinish)} · {duration(c.minutes)}</Text>
        <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]} numberOfLines={1}>{line}</Text>
        <View style={styles.chips}>
          {officer ? (
            <View style={[styles.chip, { backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }]}>
              <Text style={[ui.meta, { color: t.ink, fontWeight: '600' }]} numberOfLines={1}>{c.officer}</Text>
            </View>
          ) : null}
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
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
})
