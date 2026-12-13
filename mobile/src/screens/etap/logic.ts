import type { EtapRow, EtapRowInput } from '../../api/etap.ts'
import { addIsoDays, hm } from '../cases/logic'

/** What the officer edits for one row: the on-call date, start time, end time and whether it ends the next day. */
export interface Draft { date: string; from: string; to: string; nextDay: boolean }

/** The duty always ends the morning after the on-call date, so there is no next-day choice. */
export const toDraft = (r: EtapRowInput): Draft => ({ date: r.date, from: hm(r.fromTime), to: hm(r.toTime), nextDay: true })
export const toInput = (d: Draft): EtapRowInput => ({
  date: d.date, fromDate: d.date, fromTime: `${d.from}:00`, toDate: d.nextDay ? addIsoDays(d.date, 1) : d.date, toTime: `${d.to}:00`,
})

/** The usual times: 08:00 to 08:00 the next day on a weekend or public holiday, else 17:00 to 08:00. */
export const usual = (rest: boolean): Omit<Draft, 'date'> => ({ from: rest ? '08:00' : '17:00', to: '08:00', nextDay: true })

export const hours = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}m` : ''}`

/** True when the drafts equal what the server has saved (so its computed columns apply). */
export const isSaved = (rows: Draft[], saved: EtapRow[]) =>
  JSON.stringify(rows.map(toInput)) === JSON.stringify(saved.map(r => toInput(toDraft(r))))

export const CATEGORY: Record<string, string> = {
  '2a': '4 h or more, working day', '2b': '4 h or more, rest day or holiday', '3a': 'under 4 h, working day', '3b': 'under 4 h, rest day or holiday',
}
