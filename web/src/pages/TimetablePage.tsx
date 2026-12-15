import { ActionIcon, Alert, Group, Paper, Table, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { IconChevronLeft, IconChevronRight, IconInfoCircle } from '@tabler/icons-react'
import { useState } from 'react'
import { api, type Duty, type ShiftSlot, type TimetableCell } from '../api'
import { useMe } from '../auth'
import { ErrorBox, Loading, PageHeader } from '../components/common'
import { dayOfMonth, formatDow, formatMonth, todayIso } from '../dates'
import { isDayCall, DUTY_LABEL } from '../lib'

/** The timetable's columns, in the order of the department's printed sheet. */
const COLUMNS: { duty: Duty; slot: ShiftSlot; label: string; hours: string }[] = [
  { duty: 'Primary', slot: 'OnCall', label: '1st call (ED)', hours: '5pm–8am' },
  { duty: 'Second', slot: 'DayCallOmfs', label: 'Day call OMFS', hours: '8am–5pm' },
  { duty: 'Second', slot: 'DayCallPaeds', label: 'Day call Paeds', hours: '8am–5pm' },
  { duty: 'Second', slot: 'OnCall', label: '2nd call (ward/OT)', hours: '5pm–8am' },
  { duty: 'Dsa', slot: 'OnCall', label: 'DSA', hours: '5pm–8am' },
  { duty: 'Specialist', slot: 'SpecialistOmfs', label: 'Specialist OMFS', hours: 'On call' },
  { duty: 'Specialist', slot: 'SpecialistPaeds', label: 'Specialist Paeds', hours: 'On call' },
]

const monthOf = (iso: string) => iso.slice(0, 7)
const shift = (month: string, by: number) => {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + by)
  return d.toISOString().slice(0, 7)
}

/** Every rota's published on-call for one month, side by side, like the printed timetable. */
export function TimetablePage() {
  const [month, setMonth] = useState(() => monthOf(todayIso()))
  const myId = useMe().data?.personId
  const data = useQuery({ queryKey: ['timetable', month], queryFn: () => api.timetable(month) })

  const published = new Set(data.data?.duties.filter(d => d.periods.length > 0).map(d => d.duty))
  const columns = COLUMNS.filter(c => published.has(c.duty))
  const cell = (cells: TimetableCell[], c: (typeof COLUMNS)[number]) => cells.find(x => x.duty === c.duty && x.slot === c.slot)
  const hasDayCall = (cells: TimetableCell[]) => cells.some(x => isDayCall(x.slot))

  return (
    <>
      <PageHeader title="Timetable" description="Every on-call rota for the month, from each rota's published period.">
        <Group gap="xs">
          <ActionIcon variant="default" aria-label="Previous month" onClick={() => setMonth(m => shift(m, -1))}><IconChevronLeft size={16} /></ActionIcon>
          <Text fw={500} w={140} ta="center">{formatMonth(`${month}-01`)}</Text>
          <ActionIcon variant="default" aria-label="Next month" onClick={() => setMonth(m => shift(m, 1))}><IconChevronRight size={16} /></ActionIcon>
        </Group>
      </PageHeader>
      {data.isLoading && <Loading />}
      {data.error && <ErrorBox error={data.error} />}
      {data.data && columns.length === 0 && (
        <Alert icon={<IconInfoCircle />} mt="md" title="Nothing published for this month">Each rota appears here once its period is published.</Alert>
      )}
      {data.data && columns.length > 0 && (
        <Paper className="panel" mt="md">
          <Table.ScrollContainer minWidth={140 + columns.length * 150}>
            <Table verticalSpacing={4} fz="sm" stickyHeader style={{ fontVariantNumeric: 'tabular-nums' }}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th fw={500} c="var(--text-2)" w={90}>Date</Table.Th>
                  {columns.map(c => (
                    <Table.Th key={c.duty + c.slot} fw={500} c="var(--text-2)">
                      {c.label}<Text size="xs" c="dimmed">{c.hours}</Text>
                    </Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {data.data.days.map(d => (
                  <Table.Tr key={d.date} bg={d.isWeekendHoliday ? 'var(--weekend-bg)' : undefined}>
                    <Table.Td>
                      <Text size="sm" fw={500} span>{dayOfMonth(d.date)}</Text>
                      <Text size="xs" c="dimmed" span ml={6}>{formatDow(d.date)}</Text>
                      {d.holidayName && <Text size="xs" c="var(--holiday-text)" truncate>{d.holidayName}</Text>}
                    </Table.Td>
                    {columns.map(c => {
                      const x = cell(d.cells, c)
                      // Day call is on working days only: blocked on weekends and public holidays (e.g. 25 Dec).
                      if (!x && isDayCall(c.slot) && !hasDayCall(d.cells))
                        return (
                          <Table.Td key={c.duty + c.slot} className="day-blocked">
                            {d.holidayName && <Text size="xs" c="var(--holiday-text)">Public holiday</Text>}
                          </Table.Td>
                        )
                      if (!x) return <Table.Td key={c.duty + c.slot} c="dimmed">–</Table.Td>
                      return (
                        <Table.Td key={c.duty + c.slot} fw={x.personId === myId ? 600 : undefined}
                          bg={x.personId === myId ? 'var(--shift-bg)' : undefined}>
                          {x.name ?? <Text span c="red" size="sm">Unassigned</Text>}
                          {x.phone && <Text size="xs" c="dimmed">{x.phone}</Text>}
                        </Table.Td>
                      )
                    })}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Paper>
      )}
      {data.data && data.data.duties.some(d => d.periods.length > 0) && (
        <Text size="xs" c="dimmed" mt="xs">
          From {data.data.duties.filter(d => d.periods.length > 0).map(d => `${DUTY_LABEL[d.duty]}: ${d.periods.join(', ')}`).join('; ')}.
        </Text>
      )}
    </>
  )
}
