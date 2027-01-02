import { SimpleGrid, Text } from '@mantine/core'
import type { IsoDate, RotaDay } from '../api'
import { SLOT_SHORT, usePhone } from '../lib'
import { addDays, dayOfMonth, dayOfWeek, endOfMonth, formatMonth, isWeekend, monthsBetween, todayIso } from '../dates'

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

interface Props {
  /** On-call days, plus (second callers) day-call days, which show under the on-call. */
  days: RotaDay[]
  highlightPersonId?: string | null
  onDayClick?: (day: RotaDay) => void
  /** Draw every date of each month, not just the given days (for a personal view with few days). */
  fillMonths?: boolean
  /** Public holidays for dates without a RotaDay (only used with fillMonths). */
  holidays?: Map<IsoDate, string>
}

/** Month calendars showing who is on call each day. */
export function RotaCalendar({ days: all, highlightPersonId, onDayClick, fillMonths, holidays }: Props) {
  const phone = usePhone()
  const today = todayIso()
  // A specialist rota has no single on-call: OMFS is the day's main line, PAEDS sits under it.
  const main = all.some(d => d.slot === 'OnCall') ? 'OnCall' : 'SpecialistOmfs'
  const days = all.filter(d => d.slot === main)
  const dayCalls = dayCallsByDate(all, main)
  if (days.length === 0) return null
  // A personal calendar only says "On call", which fits a phone's grid; a full rota names someone every day, so phones get a list.
  if (phone && !fillMonths) return <RotaList days={days} dayCalls={dayCalls} highlightPersonId={highlightPersonId} onDayClick={onDayClick} />
  const byDate = new Map(days.map(d => [d.date, d]))
  const months = monthsBetween(days[0].date, days[days.length - 1].date)

  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="xl">
      {months.map(month => {
        const cells: (IsoDate | null)[] = Array.from({ length: (dayOfWeek(month) + 6) % 7 }, () => null)
        for (let d = month; d <= endOfMonth(month); d = addDays(d, 1)) cells.push(d)

        return (
          <div key={month}>
            <Text fw={500} mb={8}>{formatMonth(month)}</Text>
            <div className="month-grid">
              {DOW.map(d => <div key={d} className="dow">{d}</div>)}
              {cells.map((date, i) => {
                const day = date ? byDate.get(date) : undefined
                if (date && !day && fillMonths) {
                  const ph = holidays?.get(date)
                  return (
                    <div key={date} className={`rota-day empty${isWeekend(date) || ph ? ' day-weekend' : ''}${ph ? ' holiday' : ''}${date === today ? ' today' : ''}`} title={ph}>
                      <div className="rota-date"><span>{dayOfMonth(date)}</span>{ph && <span className="rota-ph">PH</span>}</div>
                    </div>
                  )
                }
                if (!date || !day) return <div key={date ?? `b${i}`} />

                const cls = `rota-day ${dayClasses(day, highlightPersonId, !!onDayClick)}${date === today ? ' today' : ''}`

                return (
                  <div
                    key={date}
                    className={cls}
                    role={onDayClick ? 'button' : undefined}
                    tabIndex={onDayClick ? 0 : undefined}
                    onClick={() => onDayClick?.(day)}
                    onKeyDown={e => { if (onDayClick && (e.key === 'Enter' || e.key === ' ')) onDayClick(day) }}
                    title={day.holidayName ?? undefined}
                  >
                    <div className="rota-date"><span>{dayOfMonth(date)}</span>{day.holidayName && <span className="rota-ph">PH</span>}</div>
                    <div className="rota-name">{SLOT_SHORT[day.slot] && `${SLOT_SHORT[day.slot]}: `}{day.personName ?? 'Unassigned'}</div>
                    <DayCalls days={dayCalls.get(date)} highlightPersonId={highlightPersonId} onDayClick={onDayClick} />
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </SimpleGrid>
  )
}

const dayClasses = (day: RotaDay, highlightPersonId: string | null | undefined, clickable: boolean) => [
  day.isWeekendHoliday && 'day-weekend',
  day.holidayName && 'holiday',
  !day.personId && 'unassigned',
  highlightPersonId && day.personId === highlightPersonId && 'mine',
  day.isManual && 'manual',
  clickable && 'clickable',
].filter(Boolean).join(' ')

const dayCallsByDate = (days: RotaDay[], main: RotaDay['slot']) => {
  const map = new Map<IsoDate, RotaDay[]>()
  for (const d of days) if (d.slot !== main) map.set(d.date, [...(map.get(d.date) ?? []), d])
  return map
}

/** The day's other slots under its main line (second callers' day call, the PAEDS specialist); each line opens its own slot. */
function DayCalls({ days, highlightPersonId, onDayClick }: { days?: RotaDay[] } & Pick<Props, 'highlightPersonId' | 'onDayClick'>) {
  if (!days) return null
  // A specialist's line counts as much as the main one: same type, never cut off, red while it's empty.
  return days.map(d => { const full = d.slot === 'SpecialistPaeds'; return (
    <Text key={d.slot} className={full ? 'rota-name' : undefined} size="xs" truncate={!full}
      c={!d.personId ? 'var(--leave-text)' : full ? 'var(--ink)' : 'var(--text-2)'}
      fw={highlightPersonId && d.personId === highlightPersonId ? 600 : undefined}
      td={d.isManual ? 'underline dotted' : undefined}
      onClick={onDayClick ? e => { e.stopPropagation(); onDayClick(d) } : undefined}>
      {SLOT_SHORT[d.slot]}: {d.personName ?? 'Unassigned'}
    </Text>
  ) })
}

/** Phone layout: one row per day, grouped by month, so full names fit. */
function RotaList({ days, dayCalls, highlightPersonId, onDayClick }: Pick<Props, 'days' | 'highlightPersonId' | 'onDayClick'> & { dayCalls: Map<IsoDate, RotaDay[]> }) {
  const months = monthsBetween(days[0].date, days[days.length - 1].date)
  return (
    <div>
      {months.map(month => {
        const inMonth = days.filter(d => d.date >= month && d.date <= endOfMonth(month))
        if (inMonth.length === 0) return null
        return (
          <section key={month} className="rota-list-month">
            <Text fw={500} mb={8}>{formatMonth(month)}</Text>
            <div className="rota-list">
              {inMonth.map(day => (
                <div
                  key={day.date}
                  className={`rota-row ${dayClasses(day, highlightPersonId, !!onDayClick)}`}
                  role={onDayClick ? 'button' : undefined}
                  tabIndex={onDayClick ? 0 : undefined}
                  onClick={() => onDayClick?.(day)}
                  onKeyDown={e => { if (onDayClick && (e.key === 'Enter' || e.key === ' ')) onDayClick(day) }}
                >
                  <div className="rota-row-date">
                    <span className="rota-row-dow">{DOW[(dayOfWeek(day.date) + 6) % 7]}</span>
                    <span className="rota-row-num">{dayOfMonth(day.date)}</span>
                  </div>
                  <div className="rota-row-name">
                    {SLOT_SHORT[day.slot] && `${SLOT_SHORT[day.slot]}: `}{day.personName ?? 'Unassigned'}
                    {day.holidayName && <Text size="xs" c="var(--holiday-text)" truncate>{day.holidayName}</Text>}
                    <DayCalls days={dayCalls.get(day.date)} highlightPersonId={highlightPersonId} onDayClick={onDayClick} />
                  </div>
                  {day.holidayName && <span className="rota-row-ph">PH</span>}
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
