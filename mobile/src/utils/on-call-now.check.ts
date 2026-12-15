// Run: node src/utils/on-call-now.check.ts   (Node 22+, plain asserts)
import assert from 'node:assert/strict'

import type { RotaDay } from '../api/types.ts'
import { nextOnCall, onCallNow } from './on-call-now.ts'

const day = (date: string, name: string, isWeekendHoliday = false): RotaDay =>
  ({ date, isWeekendHoliday, holidayName: null, personId: name, personName: name, isManual: false })
const rota = new Map([
  ['2026-12-12', day('2026-12-12', 'Sat officer', true)],   // Saturday
  ['2026-12-13', day('2026-12-13', 'Sun officer', true)],   // Sunday
  ['2026-12-14', day('2026-12-14', 'Mon officer')],         // Monday, a working day
])
const at = (iso: string) => new Date(iso)
const run = (when: string, today: string, yesterday: string) => onCallNow(at(when), today, yesterday, d => rota.get(d))

// 02:00 Sunday: Saturday's officer, until 08:00.
let c = run('2026-12-13T02:00:00', '2026-12-13', '2026-12-12')
assert.deepEqual([c.day?.personName, c.status, c.hours], ['Sat officer', 'now', 'Until 08:00'])
// 08:00 Sunday (weekend): Sunday's officer has started.
c = run('2026-12-13T08:00:00', '2026-12-13', '2026-12-12')
assert.deepEqual([c.day?.personName, c.status, c.hours], ['Sun officer', 'now', 'Until 08:00 tomorrow'])
// 10:00 Monday (working day): nobody yet, Monday's officer from 17:00.
c = run('2026-12-14T10:00:00', '2026-12-14', '2026-12-13')
assert.deepEqual([c.day?.personName, c.status, c.hours], ['Mon officer', 'later', 'From 17:00 today'])
// 17:30 Monday: Monday's officer is on.
c = run('2026-12-14T17:30:00', '2026-12-14', '2026-12-13')
assert.deepEqual([c.date, c.status], ['2026-12-14', 'now'])
// 07:59 Monday: still Sunday's officer.
c = run('2026-12-14T07:59:00', '2026-12-14', '2026-12-13')
assert.deepEqual([c.day?.personName, c.date], ['Sun officer', '2026-12-13'])
// Next: after Saturday's officer (02:00 Sunday) comes Sunday's from 08:00 today; after Sunday's, Monday's from 17:00 tomorrow.
const get = (d: string) => rota.get(d)
let n = nextOnCall(run('2026-12-13T02:00:00', '2026-12-13', '2026-12-12'), '2026-12-13', '2026-12-14', get)
assert.deepEqual([n?.day?.personName, n?.hours], ['Sun officer', 'From 08:00 today'])
n = nextOnCall(run('2026-12-13T09:00:00', '2026-12-13', '2026-12-12'), '2026-12-13', '2026-12-14', get)
assert.deepEqual([n?.day?.personName, n?.hours], ['Mon officer', 'From 17:00 tomorrow'])
// Working day before 17:00: the card already shows tonight's officer, so no "next".
assert.equal(nextOnCall(run('2026-12-14T10:00:00', '2026-12-14', '2026-12-13'), '2026-12-14', '2026-12-15', get), null)
console.log('on-call-now ok')
