// Run: node src/screens/leave-requests/logic.check.ts   (Node 22+, plain asserts)
import assert from 'node:assert/strict'

import type { LeaveRequestRange } from '../../api/leave-requests.ts'
import { dayCount, groupRequests, rangeWords } from './logic.ts'

assert.equal(rangeWords('2026-01-04', '2026-01-04'), 'Sun 4 Jan · 1 day')
assert.equal(rangeWords('2026-01-05', '2026-01-09'), 'Mon 5 – Fri 9 Jan · 5 days')
assert.equal(rangeWords('2025-12-29', '2026-01-02'), 'Mon 29 Dec 2025 – Fri 2 Jan 2026 · 5 days')
assert.equal(rangeWords('2026-01-30', '2026-02-02'), 'Fri 30 Jan – Mon 2 Feb · 4 days')
assert.equal(dayCount('2026-03-28', '2026-03-30'), 3)

const r = (id: string, status: LeaveRequestRange['status'], startDate: string) =>
  ({ id, status, startDate, endDate: startDate }) as LeaveRequestRange
const g = groupRequests([r('a', 'Approved', '2026-01-01'), r('b', 'Pending', '2026-02-01'), r('c', 'Pending', '2026-01-10'),
  r('d', 'Cancelled', '2026-01-01'), r('e', 'Approved', '2026-03-01')])
assert.deepEqual(g.map(x => x.title), ['Pending', 'Approved', 'Withdrawn or removed'])
assert.deepEqual(g[0].rows.map(x => x.id), ['c', 'b'])
assert.deepEqual(g[1].rows.map(x => x.id), ['e', 'a'])
console.log('leave-requests logic ok')
