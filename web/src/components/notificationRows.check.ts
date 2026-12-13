// Run: node src/components/notificationRows.check.ts   (Node 22.6+ strips the types)
import { buildSections } from './notificationRows.ts'

const now = new Date(2026, 11, 13, 12, 0).getTime()
const at = (daysAgo: number) => new Date(now - daysAgo * 24 * 60 * 60 * 1000).toISOString()
const n = (id: number, kind: string, daysAgo: number, link: string | null = null) =>
  ({ id, kind, title: `t${id}`, body: null, link, createdAt: at(daysAgo), read: false })

const s = buildSections([
  n(1, 'period-open', 3, '/my-leave?period=jan'),
  n(2, 'period-open', 0.1, '/my-leave?period=jan'),
  n(3, 'period-open', 0.2, '/my-leave?period=feb'),
  n(4, 'swap-request', 2),
  n(5, 'published', 10),
], now)

const shape = s.map(x => `${x.title}:${x.rows.map(r => r.n.id + (r.earlier.length ? `+${r.earlier.map(e => e.id).join(',')}` : '')).join(' ')}`)
const want = ['Today:2+1 3', 'This week:4', 'Earlier:5']
if (JSON.stringify(shape) !== JSON.stringify(want)) throw new Error(`got ${JSON.stringify(shape)}`)
console.log('notificationRows ok')
