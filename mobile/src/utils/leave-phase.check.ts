// Run: node src/utils/leave-phase.check.ts   (Node 22+, plain asserts)
import assert from 'node:assert/strict'

import { leavePhase } from './leave-phase.ts'

const now = new Date('2026-12-13T01:48:00+08:00')
const today = '2026-12-13'
const p = (status: 'Open' | 'Locked', opensAt: string | null, leaveDeadline: string | null) => ({ status, opensAt, leaveDeadline })

assert.equal(leavePhase(p('Open', '2026-12-25T00:00:00+08:00', '2026-12-31'), now, today), 'soon')    // scheduled
assert.equal(leavePhase(p('Open', '2026-12-01T00:00:00+08:00', '2026-12-31'), now, today), 'open')    // opened earlier
assert.equal(leavePhase(p('Open', null, '2026-12-13'), now, today), 'open')                            // last day
assert.equal(leavePhase(p('Open', null, null), now, today), 'open')                                    // no deadline
assert.equal(leavePhase(p('Open', null, '2026-12-12'), now, today), 'closed')                          // deadline passed
assert.equal(leavePhase(p('Locked', null, '2026-12-31'), now, today), 'closed')                        // locked early
console.log('leave-phase ok')
