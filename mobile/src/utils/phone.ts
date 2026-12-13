/** `tel:` keeps the number as written, digits and a leading + only. */
export function telUrl(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

/**
 * wa.me needs the full international number without + or zeros.
 * ponytail: a local number (leading 0) is taken as Malaysian (60), the only country the rota runs in; store numbers with +country if that changes.
 */
export function whatsAppUrl(phone: string): string {
  let d = phone.replace(/[^\d+]/g, '')
  if (d.startsWith('+')) d = d.slice(1)
  else if (d.startsWith('00')) d = d.slice(2)
  else if (d.startsWith('0')) d = '60' + d.slice(1)
  return `https://wa.me/${d.replace(/\D/g, '')}`
}
