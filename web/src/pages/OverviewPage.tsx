import { Alert, Group, Paper, SegmentedControl, Select, Stack, Switch, Text, TextInput } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { IconInfoCircle, IconSearch, IconUsers } from '@tabler/icons-react'
import { useMemo, useState } from 'react'
import { api } from '../api'
import { useMe } from '../auth'
import { ErrorBox, Legend, Loading, PageHeader, PeriodSelect, StatusBadge } from '../components/common'
import { defaultPeriod, pick, usePhone } from '../lib'
import { dayOfMonth, formatDow, formatLong, formatMonth, monthsBetween, todayIso } from '../dates'
import { useDuty } from '../auth'
import { RotaStrip } from '../components/DutySwitcher'

const ALL = 'all'

/** Read-only sheet like the old Google Sheet: people × days, leave in red, preferred in blue. */
export function OverviewPage() {
  const [chosenId, setPeriodId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [onlyLeave, setOnlyLeave] = useState(false)
  const [chosenMonth, setMonth] = useState<string | null>(null)
  const myId = useMe().data?.personId ?? null
  const phone = usePhone()

  const { duty, duties } = useDuty()
  const allPeriods = useQuery({ queryKey: ['periods'], queryFn: () => api.periods() })
  const periods = { ...allPeriods, data: allPeriods.data?.filter(p => p.duty === duty) }
  const periodId = pick(periods.data, chosenId, defaultPeriod(periods.data))?.id ?? null

  const overview = useQuery({
    queryKey: ['overview', periodId],
    queryFn: () => api.overview(periodId!),
    enabled: !!periodId,
  })

  const people = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (overview.data?.people ?? []).filter(p =>
      (!s || p.name.toLowerCase().includes(s) || p.code.toLowerCase().includes(s)) &&
      (!onlyLeave || p.leave.length > 0))
  }, [overview.data, search, onlyLeave])

  if (periods.isLoading) return <Loading />
  if (periods.error) return <ErrorBox error={periods.error} />
  if (!periods.data?.length)
    return <Stack gap="md">{duties.length > 1 && <RotaStrip />}<Alert icon={<IconInfoCircle />} title="No rota periods yet">The admin hasn't created any periods.</Alert></Stack>

  const data = overview.data
  const total = data?.people.length ?? 0

  // One month at a time fits the screen; "whole period" scrolls sideways like the old sheet.
  const months = data ? monthsBetween(data.period.startDate, data.period.endDate) : []
  const thisMonth = `${todayIso().slice(0, 7)}-01`
  const month = chosenMonth && (chosenMonth === ALL || months.includes(chosenMonth))
    ? chosenMonth
    : months.includes(thisMonth) ? thisMonth : months[0] ?? ALL
  const days = (data?.days ?? []).filter(d => month === ALL || d.date.startsWith(month.slice(0, 7)))
  const fit = month !== ALL

  // Month header spans.
  const monthSpans: { month: string; span: number }[] = []
  for (const d of days) {
    const m = d.date.slice(0, 7)
    const last = monthSpans[monthSpans.length - 1]
    if (last?.month === m) last.span++
    else monthSpans.push({ month: m, span: 1 })
  }

  const monthChoices = [...months.map(m => ({ value: m, label: formatMonth(m) })), { value: ALL, label: 'Whole period' }]

  return (
    <Stack gap="md">
      <PageHeader title="Leave overview"
        description="Everyone's leave for the period. The bottom row shows how many people are available each day.">
        <PeriodSelect periods={periods.data} value={periodId} onChange={setPeriodId} />
      </PageHeader>
      {duties.length > 1 && <RotaStrip />}

      {overview.isLoading && <Loading />}
      {overview.error && <ErrorBox error={overview.error} />}

      {data && (
        <>
          <Paper className="panel" p="sm" px="md">
            <Group justify="space-between" wrap="wrap" gap="sm">
              <Group gap="md" wrap="wrap">
                <StatusBadge status={data.period.status} opensAt={data.period.opensAt} />
                <Text size="sm" fw={500}>{formatLong(data.period.startDate)} – {formatLong(data.period.endDate)}</Text>
                <Group gap={4}><IconUsers size={16} stroke={1.5} color="var(--text-3)" /><Text size="sm" c="dimmed">{total} people</Text></Group>
                <TextInput placeholder="Find name or code" aria-label="Find" leftSection={<IconSearch size={16} />}
                  value={search} onChange={e => setSearch(e.currentTarget.value)} w={200} size="sm" />
                <Switch label="Only with leave" checked={onlyLeave} onChange={e => setOnlyLeave(e.currentTarget.checked)} />
              </Group>
              {phone
                ? <Select aria-label="Month" value={month} onChange={v => v && setMonth(v)} data={monthChoices} allowDeselect={false} w="100%" />
                : <SegmentedControl value={month} onChange={setMonth} data={monthChoices} />}
            </Group>
          </Paper>

          <div className="sheet-wrap">
            <table className={`sheet${fit ? ' sheet-fit' : ''}`}>
              <colgroup>
                <col className="name-w" />
                {days.map(d => <col key={d.date} />)}
                <col className="off-w" />
              </colgroup>
              <thead>
                <tr>
                  <th className="name-col" rowSpan={2}>Name</th>
                  {monthSpans.map(m => <th key={m.month} colSpan={m.span} className="month-head">{formatMonth(`${m.month}-01`)}</th>)}
                  <th className="off-col" rowSpan={2} title="Leave days in this view">Off</th>
                </tr>
                <tr>
                  {days.map(d => (
                    <th key={d.date} className={`day-head${d.isWeekendHoliday ? ' wk' : ''}${d.holidayName ? ' ph' : ''}`}
                      title={d.holidayName ?? formatLong(d.date)}>
                      <span className="dow">{d.holidayName ? 'PH' : formatDow(d.date)}</span>
                      <span className="dnum">{dayOfMonth(d.date)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {people.map(p => {
                  const leave = new Map(p.leave.map(l => [l.date, l]))
                  const preferred = new Set(p.preferred)
                  const off = days.filter(d => leave.has(d.date)).length
                  return (
                    <tr key={p.id} className={p.id === myId ? 'me' : ''}>
                      <td className="name-col" title={`${p.name} (${p.code})`}>
                        <span className="pname">{p.name}</span>
                        <span className="pcode">{p.code}</span>
                      </td>
                      {days.map(d => {
                        const l = leave.get(d.date)
                        if (l?.confirmed)
                          return <td key={d.date} className="cell-confirmed" title={`${p.name}: confirmed leave${l.note ? ` – ${l.note}` : ''}`}>✓</td>
                        if (l) {
                          const note = l.note
                          return <td key={d.date} className="cell-leave" title={`${p.name}: leave${note ? ` – ${note}` : ''}`}>{note ? note[0].toUpperCase() : 'L'}</td>
                        }
                        if (preferred.has(d.date))
                          return <td key={d.date} className="cell-pref" title={`${p.name}: preferred on-call`}>★</td>
                        return <td key={d.date} className={d.isWeekendHoliday ? 'wk' : ''} />
                      })}
                      <td className={`off-col${off ? '' : ' zero'}`}>{off}</td>
                    </tr>
                  )
                })}
                {people.length === 0 && (
                  <tr><td className="name-col empty" colSpan={days.length + 2}>No one matches.</td></tr>
                )}
              </tbody>
              <tfoot>
                <tr>
                  <td className="name-col">Available</td>
                  {days.map(d => {
                    const ratio = total ? d.available / total : 1
                    const cls = d.available <= 2 ? 'critical' : ratio < 0.5 ? 'low' : ''
                    return <td key={d.date} className={cls} title={`${d.available} of ${total} available`}>{d.available}</td>
                  })}
                  <td className="off-col" />
                </tr>
              </tfoot>
            </table>
          </div>

          <Group gap="lg" wrap="wrap">
            <Legend bg="var(--leave-bg)" border="var(--leave-border)" label="Leave (letter = note, e.g. A = Annual)" />
            <Legend bg="var(--confirmed-bg)" border="var(--confirmed-border)" label="✓ Confirmed leave (approved)" />
            <Legend bg="var(--pref-bg)" border="var(--pref-border)" label="★ Preferred on-call" />
            <Legend bg="var(--weekend-bg)" border="var(--line)" label="Weekend / public holiday" />
            <Legend bg="var(--warn-bg)" border="var(--warn-border)" label="Under half available" />
            <Legend bg="var(--leave-bg)" border="var(--leave-border)" label="2 or fewer available" />
          </Group>
        </>
      )}
    </Stack>
  )
}
