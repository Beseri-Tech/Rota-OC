// Titles and honorifics are not part of the name: "Dr. Faiz Hakim" is FH, not DF.
const TITLES = new Set(['dr', 'prof', 'assoc', 'mr', 'mrs', 'ms', 'miss', 'sir', 'dato', 'datuk', 'datin', 'tan', 'sri', 'puan', 'encik', 'cik', 'tuan'])

/** Up to two initials from the capitalised words of a name, skipping titles and lowercase links (bin, binti, a/l). */
export function initials(name: string | null | undefined) {
  const words = (name ?? '').split(/\s+/)
    .map(w => w.replace(/[^\p{L}]/gu, ''))
    .filter(w => w && w[0] === w[0].toUpperCase() && !TITLES.has(w.toLowerCase()))
  return words.slice(0, 2).map(w => w[0].toUpperCase()).join('') || (name ?? '').trim().charAt(0).toUpperCase()
}
