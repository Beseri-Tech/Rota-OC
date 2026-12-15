// Run: node src/screens/cases/logic.check.ts   (Node 22+, plain asserts)
import assert from 'node:assert/strict'

import type { OnCallCase } from '../../api/cases.ts'
import { blank, carryOver, caseReady, requiredFields, currentShift, duration, groupByShift, minutesBetween, seenDateFor, shiftMonth } from './logic.ts'

// Before 08:00 the shift is still yesterday's.
assert.equal(currentShift(new Date(2026, 11, 13, 7, 59)), '2026-12-12')
assert.equal(currentShift(new Date(2026, 11, 13, 8, 0)), '2026-12-13')
assert.equal(currentShift(new Date(2026, 0, 1, 2, 0)), '2025-12-31')
assert.equal(seenDateFor('2026-12-12', '01:30'), '2026-12-13')
assert.equal(seenDateFor('2026-12-12', '21:30'), '2026-12-12')

// Duration: crossing midnight, equal times = a whole day.
assert.equal(minutesBetween('22:00', '23:30'), 90)
assert.equal(minutesBetween('23:30', '00:15'), 45)
assert.equal(minutesBetween('10:00', '10:00'), 1440)
assert.equal(minutesBetween('', '10:00'), null)
assert.equal(duration(90), '1h 30m')
assert.equal(duration(65), '1h 05m')

// Carry-over keeps the shift, taggers and DSA only.
const filled = {
  ...blank('2026-12-12'), patientName: 'X', patientIdNo: '1', gender: 'MALE', department: 'OMFS', caseType: 'TRAUMA' as const,
  timeStart: '22:00', timeFinish: '23:00', taggers: 'DR A', dsaName: 'DSA B', dsaStatus: 'CALLED AND ATTENDED', confidential: true,
  referralSource: 'ED', edZone: 'RED' as const,
}
assert.equal(caseReady(filled), true)
assert.equal(caseReady({ ...filled, edZone: null }), false)
assert.deepEqual(requiredFields({ ...filled, edZone: null }).filter(f => !f.ok).map(f => f.label), ['ED zone'])
assert.equal(requiredFields(filled).every(f => f.ok), true)
assert.deepEqual(carryOver(filled, '2026-12-12'), { ...blank('2026-12-12'), taggers: 'DR A', dsaName: 'DSA B', dsaStatus: 'CALLED AND ATTENDED' })
assert.equal(caseReady(carryOver(filled, '2026-12-12')), false)
// U/L: new cases start with the default, and the next patient resets to it (not carried over).
assert.equal(blank('2026-12-12').underlyingCondition, 'NKMI, NKDFA')
assert.equal(carryOver({ ...filled, underlyingCondition: 'HTN, DM' }, '2026-12-12').underlyingCondition, 'NKMI, NKDFA')

// Grouping: newest on-call date first.
const c = (id: string, onCallDate: string, timeStart: string) => ({ id, onCallDate, date: onCallDate, timeStart } as OnCallCase)
const g = groupByShift([c('a', '2026-12-01', '20:00'), c('b', '2026-12-05', '19:00'), c('c', '2026-12-05', '22:00')])
assert.deepEqual(g.map(x => [x.date, x.rows.map(r => r.id)]), [['2026-12-05', ['c', 'b']], ['2026-12-01', ['a']]])

assert.equal(shiftMonth('2026-12', 1), '2027-01')
assert.equal(shiftMonth('2026-01', -1), '2025-12')
console.log('cases logic ok')
