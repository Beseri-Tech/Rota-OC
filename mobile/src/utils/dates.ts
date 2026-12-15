import { differenceInCalendarDays, format, parseISO } from 'date-fns'

export const todayIso = () => format(new Date(), 'yyyy-MM-dd')
export const longDate = (iso: string) => format(parseISO(iso), 'EEE d MMM')

export function daysAway(iso: string) {
  const n = differenceInCalendarDays(parseISO(iso), new Date())
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : `${n} days away`
}
