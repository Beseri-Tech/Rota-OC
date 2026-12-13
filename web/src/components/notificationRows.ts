import type { AppNotification } from '../api'

export interface Row { n: AppNotification; earlier: AppNotification[] }
export interface Section { title: string; rows: Row[] }

const DAY = 24 * 60 * 60 * 1000
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }

/** Same as the app's Inbox: newest first, leave-opening notices for one period (the period in the link) fold under the
 *  newest, then Today / This week / Earlier. */
export function buildSections(items: AppNotification[], now: number): Section[] {
  const rows: Row[] = []
  const byPeriod = new Map<string, Row>()
  for (const n of [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const period = n.kind === 'period-open' ? /[?&]period=([^&]+)/.exec(n.link ?? '')?.[1] : undefined
    const head = period ? byPeriod.get(period) : undefined
    if (head) { head.earlier.push(n); continue }
    const row = { n, earlier: [] }
    if (period) byPeriod.set(period, row)
    rows.push(row)
  }
  const today = startOfDay(now)
  const sections: Section[] = [{ title: 'Today', rows: [] }, { title: 'This week', rows: [] }, { title: 'Earlier', rows: [] }]
  for (const r of rows) {
    const t = new Date(r.n.createdAt).getTime()
    sections[t >= today ? 0 : t >= today - 6 * DAY ? 1 : 2].rows.push(r)
  }
  return sections.filter(s => s.rows.length)
}

/** "9:12 am" today, "Thu" this week, "2 Dec" before that. */
export function when(iso: string, now: number): string {
  const d = new Date(iso), today = startOfDay(now)
  if (d.getTime() >= today) return d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()
  if (d.getTime() >= today - 6 * DAY) return d.toLocaleDateString('en-GB', { weekday: 'short' })
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
