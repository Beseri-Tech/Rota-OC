// Run: node src/screens/swaps/logic.check.ts   (Node 22+, plain asserts)
import assert from 'node:assert/strict'

import type { Swap } from '../../api/swaps.ts'
import type { PublishedRota } from '../../api/types.ts'
import { canAskForSwap, groupSwaps, swapChoices, swapText } from './logic.ts'

const s = (o: Partial<Swap>): Swap => ({
  id: 'x', runId: 'r', periodName: 'P', fromPersonId: 'a', fromName: 'Dr A', fromDate: '2026-02-06',
  toPersonId: 'b', toName: 'Dr B', toDate: '2026-02-04', note: null, status: 'Pending', createdAt: '', warnings: [], ...o,
})
const g = groupSwaps([s({ id: '1' }), s({ id: '2', fromPersonId: 'b', toPersonId: 'a' }), s({ id: '3', status: 'Declined' })], 'b')
assert.deepEqual([g.waiting.map(x => x.id), g.sent.map(x => x.id), g.earlier.map(x => x.id)], [['1'], ['2'], ['3']])
// A (from) holds Fri 6 Feb and offers it for B's Wed 4 Feb: B would take the 6th and give the 4th.
assert.equal(swapText(s({}), 'b'), "Dr A asks for your Wed 4 Feb; they'd give you Fri 6 Feb")
assert.equal(swapText(s({}), 'a'), "You asked Dr B for their Wed 4 Feb; you'd give them Fri 6 Feb")

const rota = (inReview: boolean, swapDeadline: string | null) => ({
  inReview, period: { swapDeadline }, days: [
    { date: '2026-02-01', personId: 'b' }, { date: '2026-02-02', personId: 'a' }, { date: '2026-02-03', personId: null }, { date: '2026-02-04', personId: 'b' },
    { date: '2026-02-04', personId: 'c', slot: 'DayCallOmfs' },   // day call: never offered
  ],
}) as unknown as PublishedRota
assert.equal(canAskForSwap(rota(true, null), '2026-02-02', '2026-02-01'), true)
assert.equal(canAskForSwap(rota(false, null), '2026-02-02', '2026-02-01'), false)          // published, not in review
assert.equal(canAskForSwap(rota(true, '2026-01-31'), '2026-02-02', '2026-02-01'), false)   // deadline passed
assert.equal(canAskForSwap(rota(true, '2026-02-01'), '2026-02-02', '2026-02-01'), true)     // deadline day still open
assert.equal(canAskForSwap(rota(true, null), '2026-01-30', '2026-02-01'), false)            // past day
assert.deepEqual(swapChoices(rota(true, null), 'a', '2026-02-02').map(d => d.date), ['2026-02-04'])
console.log('swaps logic ok')
