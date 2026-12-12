// Run: node src/push-link.check.ts   (Node 22+, plain asserts)
import assert from 'node:assert/strict'

import { linkToRoute } from './push-link.ts'

assert.equal(linkToRoute('/my-oncall'), '/(tabs)/(rota)')
assert.equal(linkToRoute('/rota/2026-12'), '/(tabs)/(rota)')
assert.equal(linkToRoute('/my-leave'), '/(tabs)/(leave)')
assert.equal(linkToRoute('/my-leave/?x=1'), '/(tabs)/(leave)')
assert.equal(linkToRoute('/swaps'), '/(tabs)/(inbox)')
assert.equal(linkToRoute('/swaps/12'), '/(tabs)/(inbox)')
assert.equal(linkToRoute('/something-else'), '/(tabs)/(inbox)')
assert.equal(linkToRoute(null), '/(tabs)/(inbox)')
assert.equal(linkToRoute(''), '/(tabs)/(inbox)')
console.log('push-link ok')
