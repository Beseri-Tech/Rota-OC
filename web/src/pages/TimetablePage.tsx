import { ActionIcon, Alert, Button, Group, Paper, Stack, Table, Text, TextInput } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { IconChevronLeft, IconChevronRight, IconDownload, IconFileText, IconInfoCircle, IconPhone, IconSearch } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { api, type Duty, type ShiftSlot, type TimetableCell, type TimetableDay } from '../api'
import { useMe } from '../auth'
import { ErrorBox, Loading, PageHeader } from '../components/common'
import { dayOfMonth, dayOfWeek, formatDow, formatMonth, todayIso } from '../dates'
import { DUTY_LABEL, isDayCall, usePhone } from '../lib'

type Column = { duty: Duty; slot: ShiftSlot; label: string; hours: string }

/** The timetable's columns, grouped by rota, in the order of the department's printed sheet. */
/** Each rota's colour (styles.css --rota-*). */
const TONE: Record<Duty, string> = { Primary: 'primary', Second: 'second', Dsa: 'dsa', Specialist: 'specialist' }

const GROUPS: { duty: Duty; title: string; columns: Column[] }[] = [
  { duty: 'Primary', title: 'First caller (ED)', columns: [{ duty: 'Primary', slot: 'OnCall', label: 'On call', hours: '5pm–8am' }] },
  {
    duty: 'Second', title: 'Second caller (ward/OT)', columns: [
      { duty: 'Second', slot: 'DayCallOmfs', label: 'Day call OMFS', hours: '8am–5pm' },
      { duty: 'Second', slot: 'DayCallPaeds', label: 'Day call PAEDS', hours: '8am–5pm' },
      { duty: 'Second', slot: 'OnCall', label: 'On call', hours: '5pm–8am' },
    ],
  },
  { duty: 'Dsa', title: 'DSA', columns: [{ duty: 'Dsa', slot: 'OnCall', label: 'On call', hours: '5pm–8am' }] },
  {
    duty: 'Specialist', title: 'Specialist', columns: [
      { duty: 'Specialist', slot: 'SpecialistOmfs', label: 'OMFS', hours: 'On call' },
      { duty: 'Specialist', slot: 'SpecialistPaeds', label: 'PAEDS', hours: 'On call' },
    ],
  },
]

const monthOf = (iso: string) => iso.slice(0, 7)
const shift = (month: string, by: number) => {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + by)
  return d.toISOString().slice(0, 7)
}
const find = (cells: TimetableCell[], c: Column) => cells.find(x => x.duty === c.duty && x.slot === c.slot)
// Day call is on working days only: blocked on weekends and public holidays (e.g. 25 Dec).
const blocked = (d: TimetableDay, c: Column) => isDayCall(c.slot) && !d.cells.some(x => isDayCall(x.slot))

/** Every rota's on-call for one month (published, or in review), side by side, like the printed timetable. */
export function TimetablePage() {
  const today = todayIso()
  const [month, setMonth] = useState(() => monthOf(today))
  const [search, setSearch] = useState('')
  const myId = useMe().data?.personId
  const phone = usePhone()
  const data = useQuery({ queryKey: ['timetable', month], queryFn: () => api.timetable(month) })

  const groups = GROUPS.filter(g => data.data?.duties.some(d => d.duty === g.duty && d.periods.length > 0))
  // Rotas shown from their review: they can still change with swaps (exports stay published only).
  const review = new Set(data.data?.days.flatMap(d => d.cells).filter(c => c.inReview).map(c => c.duty))
  const needle = search.trim().toLowerCase()
  const mark = (x: TimetableCell) => (x.personId && x.personId === myId ? 'mine' : needle && x.name?.toLowerCase().includes(needle) ? 'found' : '')

  // Open on today's row in the current month.
  const todayRow = useRef<HTMLElement | null>(null)
  useEffect(() => { todayRow.current?.scrollIntoView({ block: 'center', inline: 'nearest' }) }, [data.data])

  return (
    <>
      <PageHeader title="Timetable" description="Every on-call rota for the month, from each rota's published period (or its rota in review).">
        <Group gap="xs">
          <TextInput size="sm" placeholder="Highlight a name" leftSection={<IconSearch size={14} />} w={180}
            value={search} onChange={e => setSearch(e.currentTarget.value)} />
          <ActionIcon variant="default" size="lg" aria-label="Previous month" onClick={() => setMonth(m => shift(m, -1))}><IconChevronLeft size={16} /></ActionIcon>
          <Text fw={500} w={130} ta="center">{formatMonth(`${month}-01`)}</Text>
          <ActionIcon variant="default" size="lg" aria-label="Next month" onClick={() => setMonth(m => shift(m, 1))}><IconChevronRight size={16} /></ActionIcon>
          {month !== monthOf(today) && <Button variant="subtle" size="compact-sm" onClick={() => setMonth(monthOf(today))}>This month</Button>}
          {groups.length > 0 && (
            <>
              <Button variant="default" size="sm" leftSection={<IconDownload size={16} />} component="a" href={api.timetableFile(month, 'xlsx')}>Excel</Button>
              <Button variant="default" size="sm" leftSection={<IconFileText size={16} />} component="a" href={api.timetableFile(month, 'pdf')}>PDF</Button>
            </>
          )}
        </Group>
      </PageHeader>
      {data.isLoading && <Loading />}
      {data.error && <ErrorBox error={data.error} />}
      {data.data && groups.length === 0 && (
        <Alert icon={<IconInfoCircle />} mt="md" title="Nothing published for this month">Each rota appears here once its period is published.</Alert>
      )}

      {data.data && groups.length > 0 && phone && (
        <Stack gap="sm" mt="md">
          {data.data.days.map(d => (
            <Paper key={d.date} className={`panel tt-daycard${d.date === today ? ' today' : ''}`} p="sm"
              ref={d.date === today ? (el: HTMLDivElement | null) => { todayRow.current = el } : undefined}
              bg={d.isWeekendHoliday ? 'var(--weekend-bg)' : undefined}>
              <Group gap={6} mb={6}>
                <Text fw={600}>{formatDow(d.date)} {dayOfMonth(d.date)}</Text>
                {d.date === today && <Text size="xs" fw={600} c="var(--brand)">Today</Text>}
                {d.holidayName && <Text size="xs" c="var(--holiday-text)">{d.holidayName}</Text>}
              </Group>
              <Stack gap={4}>
                {groups.flatMap(g => g.columns.filter(c => !blocked(d, c)).map(c => {
                  const x = find(d.cells, c)
                  return (
                    <Group key={c.duty + c.slot} justify="space-between" wrap="nowrap" gap="xs">
                      <Text size="xs" c="var(--text-3)" w={120} style={{ flexShrink: 0 }}>{g.columns.length > 1 || g.duty === 'Second' ? `${DUTY_LABEL[g.duty]} ${c.label.toLowerCase()}` : g.title}</Text>
                      <Text size="sm" fw={500} truncate className={x ? `tt-name ${mark(x)}` : undefined} style={{ flex: 1 }}>
                        {x ? x.name ?? 'Unassigned' : '–'}
                        {x?.inReview && <Text span size="xs" c="var(--text-3)"> (in review)</Text>}
                      </Text>
                      {x?.phone && (
                        <ActionIcon component="a" href={`tel:${x.phone.replace(/\s+/g, '')}`} variant="subtle" size="sm" aria-label={`Call ${x.name}`}>
                          <IconPhone size={14} />
                        </ActionIcon>
                      )}
                    </Group>
                  )
                }))}
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}

      {data.data && groups.length > 0 && !phone && (
        <Paper className="panel tt-panel" mt="md">
            <Table className="tt-table" verticalSpacing={6} fz="sm" layout="fixed" style={{ fontVariantNumeric: 'tabular-nums' }}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th rowSpan={2} className="tt-date tt-head">Date</Table.Th>
                  {groups.map(g => (
                    <Table.Th key={g.duty} colSpan={g.columns.length} className={`tt-head tt-group ${TONE[g.duty]}`}>{g.title}{review.has(g.duty) && ' · in review'}</Table.Th>
                  ))}
                </Table.Tr>
                <Table.Tr>
                  {groups.flatMap(g => g.columns.map((c, i) => (
                    <Table.Th key={c.duty + c.slot} className={`tt-head tt-sub${i === 0 ? ' tt-start' : ''}`}>
                      {c.label}<Text size="xs" c="var(--text-3)" fw={400}>{c.hours}</Text>
                    </Table.Th>
                  )))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {data.data.days.map(d => (
                  <Table.Tr key={d.date} ref={d.date === today ? (el: HTMLTableRowElement | null) => { todayRow.current = el } : undefined}
                    className={[d.isWeekendHoliday && 'weekend', d.date === today && 'today', dayOfWeek(d.date) === 1 && 'week-start'].filter(Boolean).join(' ')}>
                    <Table.Td className="tt-date">
                      <Group gap={6} wrap="nowrap">
                        <Text size="sm" fw={600} w={20} ta="right">{dayOfMonth(d.date)}</Text>
                        <Text size="xs" c="var(--text-2)">{formatDow(d.date)}</Text>
                        {d.date === today && <span className="tt-today-chip">Today</span>}
                      </Group>
                      {d.holidayName && <Text size="xs" c="var(--holiday-text)" truncate maw={110}>{d.holidayName}</Text>}
                    </Table.Td>
                    {groups.flatMap(g => g.columns.map((c, i) => {
                      const x = find(d.cells, c)
                      const cls = i === 0 ? 'tt-start' : ''
                      if (!x && blocked(d, c))
                        return (
                          <Table.Td key={c.duty + c.slot} className={`day-blocked ${cls}`}>
                            {d.holidayName && i === 0 && <Text size="xs" c="var(--holiday-text)">No day call</Text>}
                          </Table.Td>
                        )
                      if (!x) return <Table.Td key={c.duty + c.slot} className={cls} c="var(--text-3)">–</Table.Td>
                      return (
                        <Table.Td key={c.duty + c.slot} className={cls} title={x.phone ?? undefined}>
                          {x.name
                            ? <span className={`tt-name ${mark(x)}`}>{x.personId === myId ? 'You' : x.name}</span>
                            : <Text span c="var(--leave-text)" size="sm">Unassigned</Text>}
                        </Table.Td>
                      )
                    }))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
        </Paper>
      )}
      {data.data && groups.length > 0 && (
        <Text size="xs" c="var(--text-3)" mt="xs">
          From {data.data.duties.filter(d => d.periods.length > 0).map(d => `${DUTY_LABEL[d.duty]}: ${d.periods.join(', ')}`).join('; ')}.
          {!phone && ' Hover a name for their phone number.'}
        </Text>
      )}
    </>
  )
}
