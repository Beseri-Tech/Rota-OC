import { format, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { type ReactNode, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'

import { type OnCallCase, useCases } from '@/api/cases'
import { useMe } from '@/api/queries'
import { Button, Empty, ErrorState, Icon, type IconName, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'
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
          {/* One row (scrolls sideways on narrow phones): case type | department, same pills, so the filters read as one strip. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
            <Chips options={['TRAUMA', 'NON-TRAUMA']} labels={{ TRAUMA: 'Trauma', 'NON-TRAUMA': 'Non-trauma' }} value={type} onChange={setType} tones={typeTone(t)} />
            {depts.length > 1 ? (
              <>
                <View style={[styles.divider, { backgroundColor: t.line }]} />
                <Chips options={depts} value={dept} onChange={setDept} tones={Object.fromEntries(depts.map(d => [d, deptTone(t, d)]))} />
              </>
            ) : null}
          </ScrollView>
        </View>
      ) : null}
      {!list.data ? <Text style={[ui.meta, { color: t.text2, textAlign: 'center' }]}>Loading...</Text> : all.length === 0 ? (
        filtering ? <Empty title="No matching cases" hint="Change the search or the filters." />
          : <Empty title="No cases this month" hint="Cases recorded while on call appear here." />
      ) : (
        <>
          <Section title="My cases" icon={{ ios: 'person.crop.circle', md: 'account_circle' }} tone={{ bg: t.brandSoft, fg: t.brand }} hint={mine.length ? `${mine.length} case${mine.length === 1 ? '' : 's'}, ${duration(total)} in total` : undefined}>
            {mine.length ? <Days cases={mine} onOpen={open} accent={t.brand} /> : <Text style={[ui.meta, { color: t.text2 }]}>None recorded this month.</Text>}
          </Section>
          {others.length ? (
            <Section title="Other officers" icon={{ ios: 'person.2', md: 'group' }} tone={{ bg: t.prefBg, fg: t.prefText }} hint={`${others.length} case${others.length === 1 ? '' : 's'}`}>
              <Days cases={others} onOpen={open} accent={t.prefBorder} officer />
            </Section>
          ) : null}
        </>
      )}
    </ScrollView>
  )
}

type Tone = { bg: string; fg: string }
const typeTone = (t: Theme): Record<string, Tone> => ({ TRAUMA: { bg: t.leaveBg, fg: t.leaveText }, 'NON-TRAUMA': { bg: t.prefBg, fg: t.prefText } })

function Section({ title, hint, icon, tone, children }: { title: string; hint?: string; icon: IconName; tone: Tone; children: ReactNode }) {
  const t = useTheme()
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.sectionHead}>
        <View style={[styles.tile, { backgroundColor: tone.bg }]}><Icon name={icon} color={tone.fg} size={16} /></View>
        <Text style={[ui.body, { flex: 1, color: t.ink, fontWeight: '700', fontSize: 17 }]} accessibilityRole="header">{title}</Text>
        {hint ? <Text style={[ui.meta, { color: t.text2 }]}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  )
}

/** Cases grouped by on-call date, newest first, on cards edged in the section's colour; officer: whose case it is on each row. */
function Days({ cases, onOpen, accent, officer = false }: { cases: OnCallCase[]; onOpen: (c: OnCallCase) => void; accent: string; officer?: boolean }) {
  const t = useTheme()
  return groupByShift(cases).map(g => (
    <View key={g.date} style={{ gap: space.xs }}>
      <View style={styles.dateHead}>
        <Icon name={{ ios: 'calendar', md: 'calendar_today' }} color={t.text3} size={14} />
        <Text style={[ui.label, { color: t.text2 }]}>On call {format(parseISO(g.date), 'EEE d MMM')}</Text>
      </View>
      <View style={[ui.group, styles.card, { backgroundColor: t.card, borderColor: t.line, borderLeftColor: accent }]}>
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

/** Without the "Dr" prefix, which every officer has. */
const shortName = (name: string) => name.split(/\s+/).filter(w => !/^dr\.?$/i.test(w)).join(' ')

/** Department colours: OMFS cyan, PAEDS purple; anything else the brand tint. */
export const deptTone = (t: Theme, d: string): Tone & { line: string } =>
  d === 'OMFS' ? { bg: t.shiftBg, fg: t.shiftText, line: t.shiftBorder }
    : d === 'PAEDS' ? { bg: t.confirmedBg, fg: t.confirmedText, line: t.confirmedBorder }
      : { bg: t.brandSoft, fg: t.brandDark, line: t.brand }

function Row({ c, onPress, officer }: { c: OnCallCase; onPress: () => void; officer: boolean }) {
  const t = useTheme()
  const type = c.caseType ? typeTone(t)[c.caseType] : undefined
  // ED referrals in their zone's colour (the form's colours): green, yellow or red.
  const zone = c.referralSource === 'ED' && c.edZone
    ? ({ GREEN: { bg: t.okBg, fg: t.okText }, YELLOW: { bg: t.warnBg, fg: t.warnText }, RED: { bg: t.leaveBg, fg: t.leaveText } })[c.edZone] : null
  const zoneName = c.edZone ? c.edZone[0] + c.edZone.slice(1).toLowerCase() : ''
  const dept = c.department ? deptTone(t, c.department) : null
  const line = [c.patientName, c.gender === 'MALE' ? 'M' : c.gender === 'FEMALE' ? 'F' : null, c.age].filter(Boolean).join(' · ')
  /** A tag: soft fill, a dot (or icon) in its colour, short text. */
  const tag = (label: string, tone: Tone, icon?: IconName) => (
    <View key={label} style={[styles.chip, { backgroundColor: tone.bg }]}>
      {icon ? <Icon name={icon} color={tone.fg} size={11} /> : <View style={[styles.dot, { backgroundColor: tone.fg }]} />}
      <Text style={[styles.chipText, { color: tone.fg }]}>{label}</Text>
    </View>
  )
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${line}${c.department ? `, ${c.department}` : ''}${officer ? `, ${c.officer}` : ''}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.surface }]}>
      <View style={{ flex: 1, gap: space.xs }}>
        {/* Time on the left, the department as a badge on the right: the two things scanned first. */}
        <View style={styles.top}>
          <Text style={[ui.meta, { color: t.text2 }]}>{hm(c.timeStart)}–{hm(c.timeFinish)} · {duration(c.minutes)}</Text>
          {dept && c.department ? (
            <View style={[styles.dept, { backgroundColor: dept.bg, borderColor: dept.line }]}>
              <Text style={[styles.deptText, { color: dept.fg }]}>{c.department}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]} numberOfLines={1}>{line}</Text>
        {type || c.referralSource || c.confidential ? (
          <View style={styles.chips}>
            {type && c.caseType ? tag(c.caseType === 'TRAUMA' ? 'Trauma' : 'Non-trauma', type) : null}
            {zone ? tag(`ED · ${zoneName}`, zone) : c.referralSource ? tag(c.referralSource, { bg: t.surface, fg: t.text2 }) : null}
            {c.confidential ? tag('Confidential', { bg: t.warnBg, fg: t.warnText }, { ios: 'lock.fill', md: 'lock' }) : null}
          </View>
        ) : null}
        {/* Whose case: its own last line, the whole width, so most of the name fits. */}
        {officer ? (
          <View style={styles.officer}>
            <Icon name={{ ios: 'person.fill', md: 'person' }} color={t.prefText} size={13} />
            <Text style={[ui.meta, { color: t.prefText, fontWeight: '600', flexShrink: 1 }]} numberOfLines={1}>{shortName(c.officer)}</Text>
          </View>
        ) : null}
      </View>
      <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.md, paddingBottom: space.xl },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 3 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  filters: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  divider: { width: 1, height: 24 },
  dept: { borderRadius: 6, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 1 },
  deptText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  chipText: { fontSize: 12, fontWeight: '600' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  officer: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 2 },
  card: { borderLeftWidth: 4 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm },
  tile: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  dateHead: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.xs },
})
