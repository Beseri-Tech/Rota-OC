import { useEffect, useState } from 'react'
import { AppState } from 'react-native'

/**
 * Who covers right now. Usual hours (as the ETAP claim): working days 17:00 to 08:00 next day, weekends and public
 * holidays 08:00 to 08:00. So before 08:00 it is still yesterday's officer, and between 08:00 and 17:00 on a working
 * day nobody is on call yet: today's officer starts at 17:00.
 */
export type Coverage<D extends Day = Day> = {
  /** The rota date whose officer this is. */
  date: string
  day: D | undefined
  /** now: on call at this moment; later: starts later today. */
  status: 'now' | 'later'
  /** e.g. "Until 08:00", "Until 08:00 tomorrow", "From 17:00 today". */
  hours: string
}

/** Any rota or timetable day: only whether it is a weekend or public holiday matters here. */
type Day = { isWeekendHoliday: boolean }

export function onCallNow<D extends Day>(now: Date, today: string, yesterday: string, dayOf: (date: string) => D | undefined): Coverage<D> {
  const hour = now.getHours()
  if (hour < 8) return { date: yesterday, day: dayOf(yesterday), status: 'now', hours: 'Until 08:00' }
  const day = dayOf(today)
  const start = day?.isWeekendHoliday ? 8 : 17
  return hour >= start
    ? { date: today, day, status: 'now', hours: 'Until 08:00 tomorrow' }
    : { date: today, day, status: 'later', hours: `From ${start}:00 today` }
}

/** Who takes over after `cover`: today's officer after yesterday's, tomorrow's after today's. None while today's hasn't started. */
export function nextOnCall<D extends Day>(cover: Coverage<D>, today: string, tomorrow: string, dayOf: (date: string) => D | undefined):
  { date: string; day: D | undefined; hours: string } | null {
  if (cover.status === 'later') return null
  const date = cover.date === today ? tomorrow : today
  const day = dayOf(date)
  return { date, day, hours: `From ${day?.isWeekendHoliday ? '08:00' : '17:00'} ${date === today ? 'today' : 'tomorrow'}` }
}


/**
 * Re-renders at each handover (08:00, 17:00) and at midnight, and when the app comes back to the front, so Home's
 * "who is on call now" switches over without a pull to refresh.
 */
export function useHandoverTick() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const next = new Date(now)
    const hour = now.getHours()
    next.setHours(hour < 8 ? 8 : hour < 17 ? 17 : 24, 0, 1, 0)
    const id = setTimeout(() => setNow(new Date()), next.getTime() - now.getTime())
    const sub = AppState.addEventListener('change', s => { if (s === 'active' && Date.now() >= next.getTime()) setNow(new Date()) })
    return () => { clearTimeout(id); sub.remove() }
  }, [now])
  return now
}
