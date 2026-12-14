import NetInfo from '@react-native-community/netinfo'
import { dehydrate } from '@tanstack/react-query'
import { fetch as expoFetch } from 'expo/fetch'
import { useState } from 'react'
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native'

import { API, fetchImpl } from '@/api/client'
import { queryClient } from '@/api/cache'
import { getAccessToken } from '@/api/session'
import { Button, Card, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

/** Preview/dev builds only (the More screen hides the row otherwise). */
const TIMEOUT_MS = 30_000
const RUNS = 3

type Row = { label: string; ms: (number | string)[]; unit?: string }

async function timed(url: string, f: typeof fetch, token?: string | null): Promise<number | string> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  const start = Date.now()
  try {
    const res = await f(url, { headers: token ? { Authorization: `Bearer ${token}` } : undefined, signal: ctl.signal })
    await res.text()
    return res.ok ? Date.now() - start : `HTTP ${res.status}`
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    return ctl.signal.aborted ? 'timeout' : /UnknownHost|resolve host/i.test(m) ? 'no DNS' : /ConnectException|connect/i.test(m) ? 'no connect' : m
  } finally {
    clearTimeout(timer)
  }
}

const lag = () => new Promise<number>(r => { const s = Date.now(); setTimeout(() => r(Date.now() - s), 0) })

async function repeat(n: number, f: () => Promise<number | string>) {
  const out: (number | string)[] = []
  for (let i = 0; i < n; i++) out.push(await f())
  return out
}

function stats(ms: (number | string)[]) {
  const n = ms.filter((x): x is number => typeof x === 'number').sort((a, b) => a - b)
  return n.length ? `min ${n[0]} / median ${n[Math.floor(n.length / 2)]} / max ${n[n.length - 1]}` : ''
}

const show = (r: Row) => `${r.ms.map(x => (typeof x === 'number' ? x + (r.unit ?? ' ms') : x)).join(', ')}  ${stats(r.ms)}`

export function ConnectionTest() {
  const t = useTheme()
  const impl = fetchImpl.useValue()
  const [rows, setRows] = useState<Row[]>([])
  const [net, setNet] = useState('')
  const [busy, setBusy] = useState(false)
  const rn = fetch
  const ex = expoFetch as unknown as typeof fetch

  const run = async () => {
    setBusy(true)
    setRows([])
    const acc: Row[] = []
    const add = (r: Row) => { acc.push(r); setRows([...acc]) }
    try {
      const n = await NetInfo.fetch()
      setNet(`${n.type}${n.isConnected ? '' : ' (offline)'}`)
    } catch { setNet('unknown') }
    // JS stalls during the whole run: a 250 ms tick that records how late it fires, and when.
    const t0 = Date.now()
    let last = t0
    const stalls: { at: number; ms: number }[] = []
    const tick = setInterval(() => { const now = Date.now(); const late = now - last - 250; if (late > 500) stalls.push({ at: Math.round((now - t0) / 1000), ms: late }); last = now }, 250)
    const gap = () => new Promise(r => setTimeout(r, 1000))
    const spaced = (n: number, f: () => Promise<number | string>) => repeat(n, async () => { const r = await f(); await gap(); return r })
    const NEW = 'https://rota-api-staging.zogami.uk'
    try {
      // The API names first, 10 times each with a 1 s gap: does the old name fail from the start, and does the new one work?
      add({ label: `Old API name ${API.replace('https://', '')}`, ms: await spaced(10, () => timed(`${API}/api/health`, rn)) })
      add({ label: 'New API name rota-api-staging.zogami.uk', ms: await spaced(10, () => timed(`${NEW}/api/health`, rn)) })
      add({ label: 'New API name, signed in (/api/auth/me)', ms: await repeat(RUNS, () => timed(`${NEW}/api/auth/me`, rn, getAccessToken())) })
      add({ label: 'Old API name, expo fetch', ms: await repeat(RUNS, () => timed(`${API}/api/health`, ex)) })
      add({ label: 'google.com', ms: await repeat(RUNS, () => timed('https://www.google.com/generate_204', rn)) })
      add({ label: '1.1.1.1 by IP (no DNS)', ms: await repeat(RUNS, () => timed('https://1.1.1.1/cdn-cgi/trace', rn)) })
      add({ label: 'JS thread lag (setTimeout 0)', ms: await repeat(5, lag) })
    } finally {
      clearInterval(tick)
    }
    add({ label: `JS stalls over 0.5 s during the run (${Math.round((Date.now() - t0) / 1000)} s)`, ms: stalls.length ? stalls.map(x => `${x.ms} ms at ${x.at}s`) : ['none'] })
    const s = Date.now()
    const json = JSON.stringify(dehydrate(queryClient))
    add({ label: 'Cache save: stringify', ms: [Date.now() - s], unit: ` ms, ${(json.length / 1024).toFixed(0)} KB` })
    setBusy(false)
  }

  const copy = () => void Share.share({
    message: [`fetchImpl: ${impl}`, `API: ${API}`, `Network: ${net}`, ...rows.map(r => `${r.label}: ${show(r)}`)].join('\n'),
  })

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page}>
      <Card>
        <Text style={[ui.meta, { color: t.text2 }]}>API calls use</Text>
        <View style={[styles.segments, { backgroundColor: t.card, borderColor: t.line }]} accessibilityRole="radiogroup">
          {(['native', 'expo'] as const).map(m => (
            <Pressable key={m} onPress={() => fetchImpl.set(m)} accessibilityRole="radio" accessibilityState={{ checked: impl === m }}
              style={[styles.segment, impl === m && { backgroundColor: t.brand }]}>
              <Text style={{ color: impl === m ? t.onBrand : t.text2, fontWeight: '600' }}>{m === 'native' ? 'Native fetch' : 'Expo fetch'}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={[ui.meta, { color: t.text3 }]}>Current: {impl}</Text>
        <Text style={[ui.meta, { color: t.text3 }]}>API: {API}</Text>
        <Text style={[ui.meta, { color: t.text3 }]}>Network: {net || 'run the test'}</Text>
      </Card>
      <Button title="Run test" onPress={() => void run()} busy={busy} />
      {rows.map(r => (
        <Card key={r.label}>
          <Text style={[ui.label, { color: t.ink }]}>{r.label}</Text>
          <Text style={[ui.meta, { color: t.text2 }]}>{show(r)}</Text>
        </Card>
      ))}
      {rows.length ? <Button title="Copy results" kind="quiet" onPress={copy} /> : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.xl, gap: space.md },
  segments: { flexDirection: 'row', borderRadius: radius.control + 4, borderWidth: StyleSheet.hairlineWidth, padding: space.xs, gap: space.xs },
  segment: { flex: 1, minHeight: 44, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
})
