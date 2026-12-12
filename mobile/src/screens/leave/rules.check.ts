// Run: node src/screens/leave/rules.check.ts   (Node 22+, plain asserts)
import assert from 'node:assert/strict'

import type { Entries, LeaveRules } from '../../api/types.ts'
import { allowances, applyMany, dayKind, differing, isFull, leaveBlockedReason, remaining, setDay, spotsLeft } from './rules.ts'

const r: LeaveRules = {
  budget: 10, extra: 2, extraReason: null, weekdayAllowance: 5, busyDayCap: 1, weekdayCap: 3, onCall: 8,
  weekendCost: 2, holidayCost: 3, peakCost: 1, peaks: [], othersOff: {}, confirmedDays: 0, periodDays: 30,
  pointsDeducted: 2, weekdaysDeducted: 1, reward: 1, rewardFrom: null, rewardDetail: null,
}
const holidays = new Set(['2026-01-05'])
const peaks = new Set(['2026-01-06'])
const kindOf = (d: string) => dayKind(d, holidays, peaks, [0, 6])

// 2026-01-03 is a Saturday, 01-05 a Monday holiday, 01-06 a peak Tuesday, 01-07 a plain Wednesday.
assert.equal(kindOf('2026-01-03'), 'weekend')
assert.equal(kindOf('2026-01-05'), 'holiday')
assert.equal(kindOf('2026-01-06'), 'peak')
assert.equal(kindOf('2026-01-07'), 'weekday')

assert.deepEqual(allowances(r), { points: 11, weekdays: 4 })
// Saturday (2) + holiday (3) + weekday (0 points, 1 weekday): 11-5 = 6 points, 4-1 = 3 weekdays left.
assert.deepEqual(remaining(['2026-01-03', '2026-01-05', '2026-01-07'], r, kindOf), { points: 6, weekdays: 3 })

assert.equal(spotsLeft(3, 1, false), 2)
assert.equal(spotsLeft(3, 1, true), 1)
assert.equal(spotsLeft(1, 1, false), 0)
assert.equal(isFull(1, 1, false), true)
assert.equal(isFull(1, 1, true), false) // my saved day stays mine

assert.match(leaveBlockedReason('weekday', 0, true, { points: 5, weekdays: 5 })!, /^Full/)
assert.match(leaveBlockedReason('weekend', 2, false, { points: 1, weekdays: 5 })!, /Not enough points \(2 needed, 1 left\)/)
assert.equal(leaveBlockedReason('weekday', 0, false, { points: 0, weekdays: 0 }), 'No weekdays left.')
assert.equal(leaveBlockedReason('weekday', 0, false, { points: 0, weekdays: 1 }), null)

const base: Entries = { leave: [{ date: '2026-01-07', note: 'Annual' }], preferred: ['2026-01-10'], excluded: false, revision: 'a' }
// Draft: leave moved off the 7th, preferred 10th kept, new leave on the 3rd.
let draft = setDay(base, '2026-01-07', null)
draft = setDay(draft, '2026-01-03', 'leave')
assert.deepEqual(differing(base, draft), ['2026-01-03', '2026-01-07'])
// Leave -> preferred on the same day counts as one change.
assert.deepEqual(differing(base, setDay(base, '2026-01-07', 'preferred')), ['2026-01-07'])
// 409: the saved set changed on the web (the 10th was cleared, the 12th added): those are the marked dates.
const server: Entries = { ...base, preferred: ['2026-01-12'], revision: 'b' }
assert.deepEqual(differing(base, server), ['2026-01-10', '2026-01-12'])
// Existing note kept when re-marking as leave.
assert.equal(setDay({ ...base, leave: [{ date: '2026-01-07', note: 'Course' }] }, '2026-01-07', 'leave').leave[0].note, 'Course')

// Select mode: several days at once, in date order, skipping what the rules forbid.
{
  const none: Entries = { leave: [], preferred: ['2026-01-10'], excluded: false }
  // 11 points: Sat 3 (2) + holiday 5 (3) + Sat 10 (2) + Sun 11 (2) = 9, then Sat 17 (2) = 11, Sun 18 would need 2 more.
  const days = ['2026-01-18', '2026-01-03', '2026-01-05', '2026-01-10', '2026-01-11', '2026-01-17', '2026-01-07']
  const { value, skipped } = applyMany(none, days, 'leave', r, kindOf, d => d === '2026-01-07')
  assert.deepEqual(value.leave.map(l => l.date), ['2026-01-03', '2026-01-05', '2026-01-10', '2026-01-11', '2026-01-17'])
  assert.deepEqual(skipped, ['2026-01-07', '2026-01-18'])   // 07 full, 18 out of points
  assert.deepEqual(value.preferred, [])                    // leave replaced the preferred Sat 10
  const pref = applyMany(value, ['2026-01-07', '2026-01-03'], 'preferred', r, kindOf, () => true)
  assert.deepEqual(pref.skipped, [])                       // prefer on-call is allowed on full days
  assert.deepEqual(pref.value.preferred, ['2026-01-03', '2026-01-07'])
  assert.deepEqual(applyMany(pref.value, ['2026-01-03', '2026-01-05'], null, r, kindOf, () => false).value.leave.map(l => l.date),
    ['2026-01-10', '2026-01-11', '2026-01-17'])
}

console.log('leave rules ok')
