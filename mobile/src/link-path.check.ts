// Run: node src/link-path.check.ts   (Node 22+, plain asserts)
import assert from 'node:assert/strict'

import { appPathFromLink as f } from './push-link.ts'

assert.equal(f('https://rota-staging.zogami.uk/my-leave?period=a1b2'), '/(tabs)/(leave)?period=a1b2')
assert.equal(f('https://rota-oc.zogami.uk/my-oncall?period=a1b2#x'), '/(tabs)/(rota)?period=a1b2')
assert.equal(f('/my-oncall'), '/(tabs)/(rota)')
assert.equal(f('https://rota-oc.zogami.uk/swaps'), '/(tabs)/(more)/swaps')
assert.equal(f('https://rota-oc.zogami.uk/leave-requests/'), '/(tabs)/(more)/leave-requests')
assert.equal(f('https://rota-oc.zogami.uk/notifications'), '/(tabs)/(inbox)')
assert.equal(f('https://rota-oc.zogami.uk/'), 'https://rota-oc.zogami.uk/')
assert.equal(f('/'), '/')
assert.equal(f('exp+rota-oc://expo-development-client/?url=http%3A%2F%2F10.0.0.1%3A8081'), 'exp+rota-oc://expo-development-client/?url=http%3A%2F%2F10.0.0.1%3A8081')
assert.equal(f('/login'), '/login')
console.log('link-path ok')
