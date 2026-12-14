// Port of api/Rota.Api/Services/CaseText.cs (WhatsApp). Keep the two in step: api/Rota.Api.Tests/Fixtures/case-text.json is checked by both.
export interface CaseText {
  department: string | null; referralSource: string | null; edZone: string | null; spokenTo: string | null; seenBy: string | null
  age: string | null; race: string | null; gender: string; patientName: string; patientIdNo: string; underlyingCondition: string | null
  caseType: string | null; presentation: string | null; investigations: string | null; diagnosis: string | null
  management: string | null; plan: string | null; prescription: string | null
}

const blank = (s: string | null | undefined) => s == null || s.trim() === ''

/** MALAY -> M, FEMALE -> F; anything unusual stays as typed. */
const initial = (s: string | null): string => {
  switch (s) {
    case null: case '': return ''
    case 'MALAY': case 'MALE': return 'M'
    case 'FEMALE': return 'F'
    case 'CHINESE': return 'C'
    case 'INDIAN': return 'I'
    case 'SIAMESE': return 'S'
    default: return s
  }
}

const formatId = (id: string) => (/^[0-9]{12}$/.test(id) ? `${id.slice(0, 6)}-${id.slice(6, 8)}-${id.slice(8)}` : id)

export function whatsAppText(c: CaseText): string {
  let out = ''
  const block = (...lines: (string | null)[]) => {
    const present = lines.filter((l): l is string => !blank(l))
    if (present.length === 0) return
    if (out.length > 0) out += '\n'
    for (const l of present) out += `${l}\n`
  }
  const section = (label: string, text: string | null) => (blank(text) ? null : `${label}:\n${text}`)

  block(c.department == null ? 'Dear Officer' : `Dear ${c.department} Officer`, c.referralSource == null ? null : `N/C from ${c.referralSource}${c.edZone == null ? '' : ` ${c.edZone} ZONE`}`)
  block(c.spokenTo == null ? null : `S/T ${c.spokenTo}`, c.seenBy == null ? null : `S/B ${c.seenBy}`)
  const age = c.age != null && /^[0-9]*$/.test(c.age) ? `${c.age}Y` : c.age ?? ''
  block([age, initial(c.race), initial(c.gender)].filter(x => x.length > 0).join('/'), c.patientName, formatId(c.patientIdNo), c.underlyingCondition == null ? null : `U/L: ${c.underlyingCondition}`)
  block(c.presentation == null ? null : `${c.caseType === 'TRAUMA' ? 'P/W' : 'C/O'}: ${c.presentation}`)
  block(section('Ix', c.investigations == null ? null : c.investigations.split(', ').map(x => `${x} ✅`).join('\n')))
  block(section('Dx', c.diagnosis))
  block(section('Mx', c.management))
  block(section('Plan', c.plan))
  block(c.prescription == null ? null : `Rx: ${c.prescription}`)
  return out.trimEnd()
}

/** What the server stores (CaseEndpoints.Apply): trimmed, upper case, empty = null, MyKad without dashes. For text built from form values just saved. */
export function normalizedCaseText(c: CaseText): CaseText {
  const up = (s: string | null) => (blank(s) ? null : s!.trim().replace(/[ \t]+/g, ' ').toUpperCase())
  const t = c.patientIdNo.trim().toUpperCase()
  const digits = t.replace(/[\s-]/g, '')
  return {
    ...c,
    department: up(c.department), referralSource: up(c.referralSource), edZone: up(c.referralSource) === 'ED' ? up(c.edZone) : null,
    spokenTo: up(c.spokenTo), seenBy: up(c.seenBy), age: up(c.age), race: up(c.race), gender: up(c.gender) ?? '',
    patientName: up(c.patientName) ?? '', patientIdNo: /^[0-9]{12}$/.test(digits) ? digits : t.replace(/\s+/g, ' '),
    underlyingCondition: up(c.underlyingCondition), caseType: up(c.caseType), presentation: up(c.presentation),
    investigations: up((c.investigations ?? '').split(',').map(x => x.trim()).filter(Boolean).join(', ')),
    diagnosis: up(c.diagnosis), management: up(c.management), plan: up(c.plan), prescription: up(c.prescription),
  }
}
