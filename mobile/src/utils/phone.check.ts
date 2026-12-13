// Run: node src/utils/phone.check.ts   (Node 22+, plain asserts)
import assert from 'node:assert/strict'

import { telUrl, whatsAppUrl } from './phone.ts'

assert.equal(telUrl('012-345 6789'), 'tel:0123456789')
assert.equal(telUrl('+60 12-345 6789'), 'tel:+60123456789')
assert.equal(whatsAppUrl('012-345 6789'), 'https://wa.me/60123456789')
assert.equal(whatsAppUrl('+60 12-345 6789'), 'https://wa.me/60123456789')
assert.equal(whatsAppUrl('0060123456789'), 'https://wa.me/60123456789')
assert.equal(whatsAppUrl('60123456789'), 'https://wa.me/60123456789')
assert.equal(whatsAppUrl('+44 7700 900123'), 'https://wa.me/447700900123')
console.log('phone ok')
