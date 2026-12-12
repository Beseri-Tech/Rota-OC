// Run: node src/push-link.check.ts   (Node 22+, plain asserts)
import assert from 'node:assert/strict'

import { noticeRoute } from './push-link.ts'

const P = 'a1b2c3'
// Rota notices open the period they are about.
assert.deepEqual(noticeRoute('review', `/my-oncall?period=${P}`), { pathname: '/(tabs)/(rota)', params: { period: P } })
assert.deepEqual(noticeRoute('published', '/my-oncall'), { pathname: '/(tabs)/(rota)', params: {} })
assert.deepEqual(noticeRoute('shift-changed', '/rota/2026-12'), { pathname: '/(tabs)/(rota)', params: {} })
// Leave notices open My Leave on that period.
assert.deepEqual(noticeRoute('period-open', `/my-leave?period=${P}`), { pathname: '/(tabs)/(leave)', params: { period: P } })
assert.deepEqual(noticeRoute('locked', `/my-leave/?period=${P}#x`), { pathname: '/(tabs)/(leave)', params: { period: P } })
// Swaps go by kind (their links point at the rota).
assert.deepEqual(noticeRoute('swap-request', '/my-oncall'), { pathname: '/(tabs)/(more)/swaps' })
assert.deepEqual(noticeRoute('swap-cancelled', null), { pathname: '/(tabs)/(more)/swaps' })
assert.deepEqual(noticeRoute(null, '/swaps/12'), { pathname: '/(tabs)/(more)/swaps' })
// Leave requests.
assert.deepEqual(noticeRoute('confirmed-leave', '/leave-requests'), { pathname: '/(tabs)/(more)/leave-requests' })
// Anything else: the Inbox.
assert.deepEqual(noticeRoute('feedback', '/admin/feedback'), { pathname: '/(tabs)/(inbox)' })
assert.deepEqual(noticeRoute(undefined, ''), { pathname: '/(tabs)/(inbox)' })
console.log('push-link ok')
