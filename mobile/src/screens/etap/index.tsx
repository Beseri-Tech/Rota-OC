import { format, parseISO } from 'date-fns'
import * as Sharing from 'expo-sharing'
import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'

import { WEB_URL } from '@/api/client'
import { downloadEtapPdf, type EtapClaim, useEtap, useSaveEtap } from '@/api/etap'
import { useMe } from '@/api/queries'
import { Button, Card, Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

import { PatientGate } from '../cases/gate'
import { addIsoDays } from '../cases/logic'
import { MonthSwitcher } from '../cases/month-switcher'
import { PickerField } from '../cases/fields'
import { CATEGORY, type Draft, hours, isSaved, toDraft, toInput, usual } from './logic'

export function Etap() {
  return <PatientGate what="the ETAP claim"><EtapMonth /></PatientGate>
}

function EtapMonth() {
  const t = useTheme()
  const me = useMe().data
  const [month, setMonth] = useState(todayIso().slice(0, 7))
  const claim = useEtap(month, !!me?.personId)

  if (me && !me.personId) return <Empty title="Officers only" hint="Only officers on the rota have an ETAP claim." />
  const locked = !!claim.data && !claim.data.profileVerified

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {locked ? (
          <Card style={{ backgroundColor: t.warnBg }}>
            <Text style={[ui.body, { color: t.warnText, fontWeight: '600' }]}>Your ETAP profile isn&apos;t verified</Text>
            <Text style={[ui.meta, { color: t.warnText }]}>The ETAP form uses your profile. Complete and verify it on the website to use this page.</Text>
            <Button title="Open profile on the website" kind="quiet" onPress={() => void WebBrowser.openBrowserAsync(`${WEB_URL}/profile`)} />
          </Card>
        ) : null}
        <MonthSwitcher month={month} onChange={setMonth} />
        {claim.error && !claim.data ? <ErrorState message={claim.error.message} onRetry={() => void claim.refetch()} /> : !claim.data ? (
          <Text style={[ui.meta, { color: t.text2, textAlign: 'center' }]}>Loading...</Text>
        ) : (
          // Read-only while the profile is unverified.
          <View pointerEvents={locked ? 'none' : 'auto'} style={[{ gap: space.md }, locked && { opacity: 0.45 }]}>
            <Claim key={month} month={month} claim={claim.data} />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

function Claim({ month, claim }: { month: string; claim: EtapClaim }) {
  const t = useTheme()
  const save = useSaveEtap(month)
  const [rows, setRows] = useState<Draft[]>(() => claim.rows.map(toDraft))
  const [pdf, setPdf] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const saved = isSaved(rows, claim.rows)
  const first = `${month}-01`
  const isRest = (d: string) => claim.restDates.includes(d)
  const free = (d: string) => !rows.some(r => r.date === d)
  const computed = new Map(claim.rows.map(r => [r.date, r]))
  const sorted = (rs: Draft[]) => [...rs].sort((a, b) => a.date.localeCompare(b.date))
  const set = (i: number, patch: Partial<Draft>) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const nextFree = () => { for (let d = first; d.startsWith(month); d = addIsoDays(d, 1)) if (free(d)) return d; return first }

  const onSave = () => save.mutate(sorted(rows).map(toInput), { onSuccess: c => setRows(c.rows.map(toDraft)) })
  const onPdf = async () => {
    setPdf({ busy: true, error: null })
    try {
      const uri = await downloadEtapPdf(month)
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone.')
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `ETAP ${month}` })
      setPdf({ busy: false, error: null })
    } catch (e) {
      setPdf({ busy: false, error: e instanceof Error ? e.message : 'Could not make the PDF.' })
    }
  }

  return (
    <>
      <View style={{ gap: space.sm }}>
        <Text style={[ui.label, { color: t.text2 }]}>On-call days</Text>
        <Text style={[ui.meta, { color: t.text2 }]}>
          Usually 17:00 to 08:00 the next day on working days, and 08:00 to 08:00 on weekends and public holidays: type what your punch card shows.
          Your rota dates this month: {claim.rotaDates.length ? claim.rotaDates.map(d => format(parseISO(d), 'd MMM')).join(', ') : 'none'}.
        </Text>
        {claim.unclaimedRotaRows.length > 0 ? (
          <Button kind="quiet" title={`Add my ${claim.unclaimedRotaRows.length} on-call ${claim.unclaimedRotaRows.length === 1 ? 'date' : 'dates'} from the rota`}
            onPress={() => setRows(rs => sorted([...rs, ...claim.unclaimedRotaRows.filter(r => free(r.date)).map(toDraft)]))} />
        ) : null}
        {rows.length === 0 ? <Text style={[ui.body, { color: t.text2, textAlign: 'center', padding: space.md }]}>No days yet. Add your rota dates or add a day.</Text> : null}
        {rows.map((r, i) => {
          const c = saved ? computed.get(r.date) : undefined
          return (
            <Card key={i}>
              <View style={styles.rowTop}>
                <View style={{ flex: 1 }}>
                  <PickerField mode="date" label="On-call date" value={r.date}
                    onPick={d => set(i, { date: d, ...(isRest(r.date) !== isRest(d) && r.from === usual(isRest(r.date)).from && r.to === usual(isRest(r.date)).to && r.nextDay ? usual(isRest(d)) : {}) })} />
                </View>
                <Pressable onPress={() => setRows(rs => rs.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel="Remove day" hitSlop={8} style={styles.remove}>
                  <Icon name={{ ios: 'trash', md: 'delete' }} color={t.error} size={20} />
                </Pressable>
              </View>
              <View style={styles.times}>
                <View style={{ flex: 1 }}><PickerField mode="time" label="From" value={r.from} onPick={x => set(i, { from: x })} /></View>
                <View style={{ flex: 1 }}><PickerField mode="time" label="To" value={r.to} onPick={x => set(i, { to: x })} /></View>
              </View>
              <View style={styles.switchRow}>
                <Text style={[ui.meta, { color: t.ink, flex: 1 }]}>Ends the next day</Text>
                <Switch value={r.nextDay} onValueChange={x => set(i, { nextDay: x })} trackColor={{ false: t.line, true: t.brand }} thumbColor="#ffffff" ios_backgroundColor={t.line} />
              </View>
              {c ? (
                <View style={{ gap: 2 }}>
                  <Text style={[ui.meta, { color: t.text2 }]}>
                    {c.caseCount} case{c.caseCount === 1 ? '' : 's'}, {hours(c.caseMinutes)} · {c.category}, {CATEGORY[c.category] ?? ''}{c.holidayName ? ` · ${c.holidayName}` : ''}
                  </Text>
                  <Text style={[ui.meta, { color: c.inRota ? t.okText : t.warnText, fontWeight: '600' }]}>
                    {c.inRota ? 'Yours in the rota' : c.rotaOfficer ? `Rota: ${c.rotaOfficer.name}` : 'Not in rota'}
                  </Text>
                </View>
              ) : <Text style={[ui.meta, { color: t.text3 }]}>Save to see the cases and category</Text>}
            </Card>
          )
        })}
        <Button kind="quiet" title="Add a day" disabled={rows.length >= 30}
          onPress={() => setRows(rs => { const d = nextFree(); return [...rs, { date: d, ...usual(isRest(d)) }] })} />
        {save.error ? <Text style={[ui.body, { color: t.error }]} accessibilityRole="alert">{save.error.message}</Text> : null}
        <Button title="Save" busy={save.isPending} disabled={saved && claim.saved} onPress={onSave} />
      </View>

      <Card>
        <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>Section C{claim.specialist ? ' · Specialist rates' : ''}</Text>
        {claim.lines.map(l => (
          <View key={l.category} style={styles.line}>
            <Text style={[ui.meta, { color: t.ink, flex: 1 }]}><Text style={{ fontWeight: '600' }}>{l.category}</Text> {l.label}</Text>
            <Text style={[ui.meta, { color: t.text2 }]}>{l.days} × {l.rate}</Text>
            <Text style={[ui.meta, { color: t.ink, fontWeight: '600', minWidth: 72, textAlign: 'right' }]}>RM {l.amount.toLocaleString()}</Text>
          </View>
        ))}
        <View style={[styles.line, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line, paddingTop: space.sm }]}>
          <Text style={[ui.meta, { color: t.ink, fontWeight: '600', flex: 1 }]}>Jumlah tuntutan</Text>
          <Text style={[ui.meta, { color: t.text2 }]}>{claim.totalDays} days</Text>
          <Text style={[ui.meta, { color: t.ink, fontWeight: '600', minWidth: 72, textAlign: 'right' }]}>RM {claim.totalAmount.toLocaleString()}</Text>
        </View>
        <Text style={[ui.meta, { color: t.text3 }]}>
          A shift counts as passive call over 4 hours when your cases on that on-call date add up to 4 hours or more
          ({claim.patients.length} patient{claim.patients.length === 1 ? '' : 's'} listed on the form). From the saved claim.
        </Text>
      </Card>

      <Card>
        <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>Download</Text>
        <Button title="ETAP form (PDF)" busy={pdf.busy} disabled={!claim.profileVerified || !saved || claim.rows.length === 0} onPress={() => void onPdf()} />
        {!saved || claim.rows.length === 0 ? <Text style={[ui.meta, { color: t.text3 }]}>Save your days first.</Text> : null}
        {pdf.error ? <Text style={[ui.meta, { color: t.error }]} accessibilityRole="alert">{pdf.error}</Text> : null}
        <Text style={[ui.meta, { color: t.text2 }]}>
          Also bring your punch card (kad perakam waktu) and bank statement (and IC copy, for your first claim). Sign section C and the
          attachment, and get your head of department to sign section D.{claim.suratArahan ? ' The surat arahan is on the website.' : ' No surat arahan is uploaded yet: ask your admin.'}
        </Text>
      </Card>
    </>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.md, paddingBottom: space.xl },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  remove: { width: 44, height: 44, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  times: { flexDirection: 'row', gap: space.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
})
