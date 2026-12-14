// Run: node src/utils/case-text.check.ts   (Node 22+, plain asserts). Same fixture as api/Rota.Api.Tests/CaseTextTests.cs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { type CaseText, normalizedCaseText, whatsAppText } from './case-text.ts'

const fixture: { name: string; case: CaseText; expected: string }[] = JSON.parse(
  readFileSync(new URL('../../../api/Rota.Api.Tests/Fixtures/case-text.json', import.meta.url), 'utf8'))

for (const f of fixture) {
  assert.equal(whatsAppText(f.case), f.expected, f.name)
}
// Form values are normalised like the server does (upper case, trimmed, MyKad without dashes, tidy Ix list).
assert.deepEqual(
  normalizedCaseText({ ...fixture[0].case, patientName: ' fake  patient one ', patientIdNo: '100711-03-0571', gender: 'male', investigations: 'opg ,  pa skull,,', diagnosis: ' ofsti' }),
  fixture[0].case,
)
console.log('case-text ok')
