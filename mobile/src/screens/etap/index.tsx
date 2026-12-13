import { format, parseISO } from 'date-fns'
import * as Sharing from 'expo-sharing'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import * as WebBrowser from 'expo-web-browser'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'

import { documentViewUrl } from '@/api/documents'
import { downloadEtapPdf, type EtapClaim, saveEtapPdfToPhone, useEtap, useSaveEtap } from '@/api/etap'
import { useMe } from '@/api/queries'
import { Button, Empty, ErrorState, Icon, styles as ui } from '@/components/ui'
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
  const router = useRouter()
  const me = useMe().data
  const [month, setMonth] = useState(todayIso().slice(0, 7))
  const claim = useEtap(month, !!me?.personId)

  if (me && !me.personId) return <Empty title="Officers only" hint="Only officers on the rota have an ETAP claim." />
  const locked = !!claim.data && !claim.data.profileVerified
  const header = (
    <>
      {locked ? (
        <View style={[styles.notice, { backgroundColor: t.warnBg }]}>
          <Text style={[ui.body, { color: t.warnText, fontWeight: '600' }]}>Your ETAP profile isn&apos;t verified</Text>
          <Text style={[ui.meta, { color: t.warnText }]}>The ETAP form uses your profile. Complete and verify it to use this page.</Text>
          <Button title="Complete ETAP profile" onPress={() => router.push('/(tabs)/(more)/etap-profile')} />
        </View>
      ) : null}
      <MonthSwitcher month={month} onChange={setMonth} />
    </>
  )

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      {claim.data ? <Claim key={month} month={month} claim={claim.data} locked={locked} header={header} /> : (
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page}>
          {header}
          {claim.error ? <ErrorState message={claim.error.message} onRetry={() => void claim.refetch()} />
            : <Text style={[ui.meta, { color: t.text2, textAlign: 'center' }]}>Loading...</Text>}
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  )
}

const rm = (n: number) => `RM ${n.toLocaleString()}`

function Claim({ month, claim, locked, header }: { month: string; claim: EtapClaim; locked: boolean; header: React.ReactNode }) {
  const t = useTheme()
  const save = useSaveEtap(month)
  const [rows, setRows] = useState<Draft[]>(() => claim.rows.map(toDraft))
  const [pdf, setPdf] = useState<{ busy: boolean; note: string | null; error: boolean }>({ busy: false, note: null, error: false })
  const saved = isSaved(rows, claim.rows)
  const clean = saved && claim.saved
  const first = `${month}-01`
  const isRest = (d: string) => claim.restDates.includes(d)
  const free = (d: string) => !rows.some(r => r.date === d)
  const computed = new Map(claim.rows.map(r => [r.date, r]))
  const sorted = (rs: Draft[]) => [...rs].sort((a, b) => a.date.localeCompare(b.date))
  const set = (i: number, patch: Partial<Draft>) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const nextFree = () => { for (let d = first; d.startsWith(month); d = addIsoDays(d, 1)) if (free(d)) return d; return first }
  const canPdf = claim.profileVerified && clean && claim.rows.length > 0

  const onSave = () => save.mutate(sorted(rows).map(toInput), { onSuccess: c => setRows(c.rows.map(toDraft)) })
  const run = async (job: () => Promise<string | null>) => {
    setPdf({ busy: true, note: null, error: false })
    try { setPdf({ busy: false, note: await job(), error: false }) }
    catch (e) { setPdf({ busy: false, note: e instanceof Error ? e.message : 'Could not make the PDF.', error: true }) }
  }
  const share = async () => {
    const uri = await downloadEtapPdf(month)
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone.')
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `ETAP ${month}` })
    return null
  }
  const savePdf = () => run(Platform.OS === 'android'
    ? async () => { const name = await saveEtapPdfToPhone(month); return name ? `Saved "${name}" to your phone.` : null }
    : share)
  const openSurat = () => {
    if (claim.suratArahan) void documentViewUrl(claim.suratArahan.documentId).then(u => WebBrowser.openBrowserAsync(u)).catch(() => {})
  }
  const monthName = format(parseISO(first), 'MMMM yyyy')

  return (
    <>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {header}
        <View pointerEvents={locked ? 'none' : 'auto'} style={[{ gap: space.md }, locked && { opacity: 0.45 }]}>
          {/* Summary: what this month's claim is worth (from the saved claim). */}
          <View style={[styles.hero, { backgroundColor: t.heroBg, experimental_backgroundImage: `linear-gradient(to top right, ${t.heroBg}, ${t.heroTo})` }]}>
            <View style={styles.heroTop}>
              <Text style={[ui.meta, styles.dim, { color: t.onHero, flex: 1 }]}>ETAP claim · {monthName}</Text>
              {claim.specialist ? <View style={styles.heroPill}><Text style={[ui.meta, { color: t.onHero, fontWeight: '600' }]}>Specialist rates</Text></View> : null}
            </View>
            <Text style={[styles.amount, { color: t.onHero }]}>{rm(claim.totalAmount)}</Text>
            <Text style={[ui.meta, styles.dim, { color: t.onHero }]}>
              {claim.totalDays} on-call day{claim.totalDays === 1 ? '' : 's'} · {claim.patients.length} patient{claim.patients.length === 1 ? '' : 's'} on the form
              {clean ? '' : ' · save to update'}
            </Text>
          </View>

          <View style={styles.sectionHead}>
            <Text style={[styles.h, { color: t.ink, flex: 1 }]}>On-call days</Text>
            <Text style={[ui.meta, { color: t.text2 }]}>{rows.length} of 30</Text>
          </View>
          <Text style={[ui.meta, { color: t.text2 }]}>Type what your punch card shows. Usually 17:00–08:00 on working days and 08:00–08:00 on rest days.</Text>
          {claim.unclaimedRotaRows.length > 0 ? (
            <Pressable accessibilityRole="button" style={[styles.rotaAdd, { backgroundColor: t.brandSoft }]}
              onPress={() => setRows(rs => sorted([...rs, ...claim.unclaimedRotaRows.filter(r => free(r.date)).map(toDraft)]))}>
              <Icon name={{ ios: 'calendar.badge.plus', md: 'event_available' }} color={t.brandDark} size={20} />
              <View style={{ flex: 1 }}>
                <Text style={[ui.body, { color: t.brandDark, fontWeight: '600' }]}>
                  Add my {claim.unclaimedRotaRows.length} rota {claim.unclaimedRotaRows.length === 1 ? 'date' : 'dates'}
                </Text>
                <Text style={[ui.meta, { color: t.brandDark }]}>{claim.unclaimedRotaRows.map(r => format(parseISO(r.date), 'd MMM')).join(', ')}</Text>
              </View>
            </Pressable>
          ) : null}

          {rows.map((r, i) => {
            const c = saved ? computed.get(r.date) : undefined
            const rest = isRest(r.date)
            return (
              <View key={i} style={[ui.group, styles.day, { backgroundColor: t.card, borderColor: t.line }]}>
                <View style={styles.dayTop}>
                  <View style={[styles.dayTag, { backgroundColor: rest ? t.okBg : t.surface }]}>
                    <Text style={[ui.meta, { color: rest ? t.okText : t.text2, fontWeight: '600' }]}>{c?.holidayName ?? (rest ? 'Rest day' : 'Working day')}</Text>
                  </View>
                  <View style={{ flex: 1 }} />
                  <Pressable onPress={() => setRows(rs => rs.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel="Remove day" hitSlop={8} style={styles.remove}>
                    <Icon name={{ ios: 'trash', md: 'delete' }} color={t.text3} size={20} />
                  </Pressable>
                </View>
                <PickerField mode="date" label="On-call date" value={r.date}
                  onPick={d => set(i, { date: d, ...(isRest(r.date) !== isRest(d) && r.from === usual(isRest(r.date)).from && r.to === usual(isRest(r.date)).to && r.nextDay ? usual(isRest(d)) : {}) })} />
                <View style={styles.times}>
                  <View style={{ flex: 1, gap: space.xs }}><Text style={[ui.meta, { color: t.text2 }]}>From</Text><PickerField mode="time" label="From" value={r.from} onPick={x => set(i, { from: x })} /></View>
                  <View style={{ flex: 1, gap: space.xs }}><Text style={[ui.meta, { color: t.text2 }]}>To</Text><PickerField mode="time" label="To" value={r.to} onPick={x => set(i, { to: x })} /></View>
                </View>
                <View style={styles.switchRow}>
                  <Text style={[ui.meta, { color: t.ink, flex: 1 }]}>Ends the next day</Text>
                  <Switch value={r.nextDay} onValueChange={x => set(i, { nextDay: x })} trackColor={{ false: t.line, true: t.brand }} thumbColor="#ffffff" ios_backgroundColor={t.line} />
                </View>
                {c ? (
                  <View style={styles.chips}>
                    <View style={[styles.chip, { backgroundColor: t.brandSoft }]}><Text style={[ui.meta, { color: t.brandDark, fontWeight: '700' }]}>{c.category}</Text></View>
                    <Text style={[ui.meta, { color: t.text2, flex: 1 }]}>{CATEGORY[c.category] ?? ''} · {c.caseCount} case{c.caseCount === 1 ? '' : 's'}, {hours(c.caseMinutes)}</Text>
                    <View style={[styles.chip, { backgroundColor: c.inRota ? t.okBg : t.warnBg }]}>
                      <Text style={[ui.meta, { color: c.inRota ? t.okText : t.warnText, fontWeight: '600' }]}>
                        {c.inRota ? 'In rota' : c.rotaOfficer ? `Rota: ${c.rotaOfficer.name}` : 'Not in rota'}
                      </Text>
                    </View>
                  </View>
                ) : <Text style={[ui.meta, { color: t.text3 }]}>Save to see the cases and category</Text>}
              </View>
            )
          })}
          <Pressable disabled={rows.length >= 30} accessibilityRole="button" style={[styles.addDay, { borderColor: t.line, opacity: rows.length >= 30 ? 0.5 : 1 }]}
            onPress={() => setRows(rs => { const d = nextFree(); return [...rs, { date: d, ...usual(isRest(d)) }] })}>
            <Icon name={{ ios: 'plus', md: 'add' }} color={t.brand} size={20} />
            <Text style={[ui.body, { color: t.brand, fontWeight: '600' }]}>Add a day</Text>
          </Pressable>
          {save.error ? <Text style={[ui.body, { color: t.error }]} accessibilityRole="alert">{save.error.message}</Text> : null}

          <Text style={[styles.h, { color: t.ink }]}>Section C</Text>
          <View style={[ui.group, styles.table, { backgroundColor: t.card, borderColor: t.line }]}>
            {claim.lines.map(l => (
              <View key={l.category} style={[styles.line, l.days === 0 && { opacity: 0.5 }]}>
                <View style={[styles.code, { backgroundColor: l.days ? t.brandSoft : t.surface }]}>
                  <Text style={[ui.meta, { color: l.days ? t.brandDark : t.text2, fontWeight: '700' }]}>{l.category}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[ui.meta, { color: t.ink }]}>{l.label}</Text>
                  <Text style={[ui.meta, { color: t.text2 }]}>{l.days} × RM {l.rate}</Text>
                </View>
                <Text style={[ui.body, styles.money, { color: t.ink }]}>{rm(l.amount)}</Text>
              </View>
            ))}
            <View style={[styles.line, styles.total, { borderTopColor: t.line }]}>
              <Text style={[ui.body, { color: t.ink, fontWeight: '700', flex: 1 }]}>Jumlah tuntutan</Text>
              <Text style={[ui.body, styles.money, { color: t.brandDark, fontWeight: '700' }]}>{rm(claim.totalAmount)}</Text>
            </View>
          </View>
          <Text style={[ui.meta, { color: t.text3 }]}>Over 4 hours means your cases on that on-call date add up to 4 hours or more.</Text>

          <Text style={[styles.h, { color: t.ink }]}>Surat arahan</Text>
          {claim.suratArahan ? (
            <Pressable onPress={openSurat} accessibilityRole="link" style={[ui.group, styles.surat, { backgroundColor: t.card, borderColor: t.line }]}>
              <View style={[styles.tile, { backgroundColor: t.confirmedBg }]}><Icon name={{ ios: 'doc.text.fill', md: 'description' }} color={t.confirmedText} size={20} /></View>
              <View style={{ flex: 1 }}>
                <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]} numberOfLines={1}>
                  Surat arahan{claim.suratArahan.reference ? ` ${claim.suratArahan.reference}` : ''}
                </Text>
                <Text style={[ui.meta, { color: t.text2 }]}>From {format(parseISO(claim.suratArahan.effectiveFrom), 'd MMM yyyy')} · Tap to open</Text>
              </View>
              <Icon name={{ ios: 'arrow.up.right', md: 'open_in_new' }} color={t.text3} size={18} />
            </Pressable>
          ) : (
            <View style={[ui.group, styles.surat, { backgroundColor: t.card, borderColor: t.line }]}>
              <View style={[styles.tile, { backgroundColor: t.surface }]}><Icon name={{ ios: 'doc.text', md: 'description' }} color={t.text3} size={20} /></View>
              <Text style={[ui.meta, { color: t.text2, flex: 1 }]}>No surat arahan is uploaded yet. Ask your admin.</Text>
            </View>
          )}

          <Text style={[styles.h, { color: t.ink }]}>Bring with your claim</Text>
          <View style={[ui.group, styles.table, { backgroundColor: t.card, borderColor: t.line }]}>
            {[
              'The ETAP form, signed in section C and on the attachment',
              'Your punch card (kad perakam waktu)',
              'A bank statement, and an IC copy for your first claim',
              claim.suratArahan ? 'The surat arahan' : null,
              'Your head of department signs section D',
            ].filter(Boolean).map(x => (
              <View key={x} style={styles.check}>
                <Icon name={{ ios: 'checkmark.circle', md: 'check_circle' }} color={t.okText} size={18} />
                <Text style={[ui.meta, { color: t.ink, flex: 1 }]}>{x}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* Bottom bar: Save while there are changes; then the PDF. */}
      {locked ? null : (
        <View style={[styles.bar, { backgroundColor: t.card, borderTopColor: t.line }]}>
          {pdf.note ? <Text style={[ui.meta, { color: pdf.error ? t.error : t.okText }]} accessibilityRole="alert">{pdf.note}</Text> : null}
          {clean ? (
            <View style={styles.barRow}>
              <View style={{ flex: 1 }}>
                <Button title={Platform.OS === 'android' ? 'Save PDF to phone' : 'Save PDF'} busy={pdf.busy} disabled={!canPdf} onPress={() => void savePdf()} />
              </View>
              {Platform.OS === 'android' ? (
                <Pressable onPress={() => void run(share)} disabled={!canPdf || pdf.busy} accessibilityRole="button" accessibilityLabel="Share the PDF"
                  style={[styles.shareBtn, { borderColor: t.line, opacity: canPdf ? 1 : 0.5 }]}>
                  <Icon name={{ ios: 'square.and.arrow.up', md: 'share' }} color={t.brand} size={20} />
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View style={styles.barRow}>
              <Text style={[ui.meta, { color: t.warnText, flex: 1 }]}>Unsaved changes</Text>
              <Button title="Save days" busy={save.isPending} onPress={onSave} />
            </View>
          )}
          {clean && claim.rows.length === 0 ? <Text style={[ui.meta, { color: t.text3 }]}>Add and save your days to make the form.</Text> : null}
        </View>
      )}
    </>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, gap: space.md, paddingBottom: space.xl },
  notice: { borderRadius: radius.card, padding: space.md, gap: space.sm },
  hero: { borderRadius: radius.card, padding: space.md + 4, gap: space.xs },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  heroPill: { borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  amount: { fontSize: 34, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dim: { opacity: 0.85 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', marginTop: space.sm },
  h: { fontSize: 17, fontWeight: '700' },
  rotaAdd: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.card, padding: space.md },
  day: { padding: space.md, gap: space.sm + 4 },
  dayTop: { flexDirection: 'row', alignItems: 'center' },
  dayTag: { borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 2 },
  remove: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  times: { flexDirection: 'row', gap: space.sm + 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
  chips: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  chip: { borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 2 },
  addDay: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 52, borderRadius: radius.card, borderWidth: 1.5, borderStyle: 'dashed' },
  table: { paddingHorizontal: space.md, paddingVertical: space.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm + 2 },
  code: { width: 36, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  money: { fontVariant: ['tabular-nums'], fontWeight: '600', textAlign: 'right', minWidth: 72 },
  total: { borderTopWidth: StyleSheet.hairlineWidth },
  surat: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, paddingVertical: space.sm },
  bar: { paddingHorizontal: space.page, paddingVertical: space.sm + 4, gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  shareBtn: { width: 50, height: 50, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
})
