import {
  Badge, Button, Group, NumberInput, Paper, SegmentedControl, Select, Stack, Table, Text, TextInput, Tooltip, UnstyledButton,
} from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IconArrowsSort, IconDeviceFloppy, IconDownload, IconEdit, IconSearch, IconX } from '@tabler/icons-react'
import { useMemo, useState } from 'react'
import { api, DUTIES, type Duty, type OfficerStatus, type TallyRow } from '../../api'
import { ErrorBox, Loading } from '../../components/common'
import { DUTY_LABEL, notifyError, notifyOk } from '../../lib'

type Sort = 'name' | 'total' | 'weekendHoliday'
type Edit = { weekday: number; weekendHoliday: number; dayCallWeeks: number }

function SortHead({ by, label, sort, onSort }: { by: Sort; label: string; sort: Sort; onSort: (s: Sort) => void }) {
  return (
    <UnstyledButton onClick={() => onSort(by)} fw={500} fz="sm" c={sort === by ? 'brand' : 'var(--text-2)'}>
      <Group gap={4} wrap="nowrap" justify="flex-end" style={{ whiteSpace: 'nowrap' }}>{label}<IconArrowsSort size={14} stroke={1.5} /></Group>
    </UnstyledButton>
  )
}

/** Shifts done per officer. Published rotas add to it automatically; the admin can correct any number. */
export function TallyTab() {
  const qc = useQueryClient()
  const tally = useQuery({ queryKey: ['admin', 'tally'], queryFn: api.admin.tally })
  const [status, setStatus] = useState<OfficerStatus | 'All'>('OnCall')
  const [district, setDistrict] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>('name')
  const [edits, setEdits] = useState<Map<string, Edit> | null>(null)   // null = not editing
  const [chosenDuty, setDuty] = useState<Duty | null>(null)
  // Each rota is balanced on its own, so the tally shows one at a time.
  const duties = DUTIES.filter(d => (tally.data ?? []).some(r => r.duty === d))
  const duty = chosenDuty && duties.includes(chosenDuty) ? chosenDuty : duties[0]

  const save = useMutation({
    mutationFn: () => api.admin.saveTally([...edits!].map(([personId, { dayCallWeeks, ...e }]) =>
      ({ personId, ...e, dayCallWeeks: duty === 'Second' ? dayCallWeeks : undefined }))),
    onSuccess: rows => {
      qc.setQueryData(['admin', 'tally'], rows)
      notifyOk(`${edits!.size} officer(s) updated.`)
      setEdits(null)
    },
    onError: e => notifyError(e, 'Could not save'),
  })

  const districts = useMemo(() => [...new Set((tally.data ?? []).map(r => r.district).filter((a): a is string => !!a))].sort(), [tally.data])

  const rows = (() => {
    const s = search.trim().toLowerCase()
    const list = (tally.data ?? []).filter(r => r.duty === duty && (status === 'All' || r.status === status) && (!district || r.district === district)
      && (!s || r.name.toLowerCase().includes(s) || r.code.toLowerCase().includes(s)))
    return sort === 'name' ? list : [...list].sort((a, b) => b[sort] - a[sort] || a.name.localeCompare(b.name))
  })()

  if (tally.isLoading) return <Loading />
  if (tally.error) return <ErrorBox error={tally.error} />

  const editing = edits !== null
  const valueOf = (r: TallyRow): Edit => edits?.get(r.personId) ?? { weekday: r.weekday, weekendHoliday: r.weekendHoliday, dayCallWeeks: r.dayCallWeeks }
  const change = (r: TallyRow, patch: Partial<Edit>) => setEdits(m => {
    const next = new Map(m)
    const v = { ...valueOf(r), ...patch }
    if (v.weekday === r.weekday && v.weekendHoliday === r.weekendHoliday && v.dayCallWeeks === r.dayCallWeeks) next.delete(r.personId)
    else next.set(r.personId, v)
    return next
  })
  const sums = rows.map(valueOf).reduce((t, v) => ({ weekday: t.weekday + v.weekday, weekend: t.weekend + v.weekendHoliday }), { weekday: 0, weekend: 0 })

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Group wrap="wrap">
          <SegmentedControl value={status} onChange={v => setStatus(v as OfficerStatus | 'All')} data={[
            { value: 'OnCall', label: 'On call' }, { value: 'Excluded', label: 'Excluded' },
            { value: 'Left', label: 'Left' }, { value: 'All', label: 'All' },
          ]} />
          {duties.length > 1 && (
            <SegmentedControl value={duty} onChange={v => { setDuty(v as Duty); setEdits(null) }}
              data={duties.map(d => ({ value: d, label: DUTY_LABEL[d] }))} />
          )}
          {districts.length > 0 && <Select placeholder="All districts" clearable w={160} data={districts} value={district} onChange={setDistrict} />}
          <TextInput placeholder="Find name or code" leftSection={<IconSearch size={16} />} value={search}
            onChange={e => setSearch(e.currentTarget.value)} w={220} />
        </Group>
        <Group>
          {editing ? (
            <>
              <Text size="sm" c="dimmed">{edits.size} changed</Text>
              <Button variant="default" leftSection={<IconX size={16} />} onClick={() => setEdits(null)}>Cancel</Button>
              <Button leftSection={<IconDeviceFloppy size={16} />} disabled={edits.size === 0} loading={save.isPending}
                onClick={() => save.mutate()}>Save changes</Button>
            </>
          ) : (
            <>
              <Button variant="default" leftSection={<IconDownload size={16} />} component="a" href={api.admin.exports.tally()}>
                Excel
              </Button>
              <Button leftSection={<IconEdit size={16} />} onClick={() => setEdits(new Map())}>Edit tally</Button>
            </>
          )}
        </Group>
      </Group>

      <Text size="sm" c="dimmed">
        Shifts done so far. Publishing a rota adds its shifts automatically; edit a number to correct it or to enter history from
        before the app. Officers marked "Not set" count as the group average for weekend balancing.
        {duty === 'Second' && ' Day call counts in weeks: each week of day call is one, however many days it had.'}
      </Text>

      <Paper className="panel">
        <Table.ScrollContainer minWidth={760}>
          <Table highlightOnHover verticalSpacing={6} style={{ fontVariantNumeric: 'tabular-nums' }}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th><SortHead by="name" label="Officer" sort={sort} onSort={setSort} /></Table.Th>
                <Table.Th fw={500} c="var(--text-2)">Clinic</Table.Th>
                <Table.Th ta="right" w={130} fw={500} c="var(--text-2)">Weekday</Table.Th>
                <Table.Th ta="right" w={160}><SortHead by="weekendHoliday" label="Weekend and PH" sort={sort} onSort={setSort} /></Table.Th>
                <Table.Th ta="right" w={110}><SortHead by="total" label="Total" sort={sort} onSort={setSort} /></Table.Th>
                {duty === 'Second' && <Table.Th ta="right" w={110} fw={500} c="var(--text-2)">Day-call weeks</Table.Th>}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.length === 0 && (
                <Table.Tr><Table.Td colSpan={5}><Text c="dimmed" ta="center" py="md">No officers match.</Text></Table.Td></Table.Tr>
              )}
              {rows.map(r => {
                const v = valueOf(r)
                const changed = edits?.has(r.personId)
                return (
                  <Table.Tr key={r.personId} bg={changed ? 'yellow.0' : undefined} opacity={r.status === 'Left' ? 0.6 : 1}>
                    <Table.Td>
                      <Text fw={500} size="sm">{r.name}</Text>
                      <Group gap={6}>
                        <Text size="xs" c="dimmed">{r.code}</Text>
                        {r.status !== 'OnCall' && <Badge size="xs" color="gray" variant="light">{r.status}</Badge>}
                        {!r.known && !changed && <Badge size="xs" color="yellow" variant="light">Not set</Badge>}
                      </Group>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{r.clinicName ?? '–'}</Text>
                      {r.district && <Text size="xs" c="dimmed">{r.district}</Text>}
                    </Table.Td>
                    {editing ? (
                      <>
                        <Table.Td><NumberInput size="xs" min={0} value={v.weekday} onChange={x => change(r, { weekday: Number(x) || 0 })} /></Table.Td>
                        <Table.Td><NumberInput size="xs" min={0} value={v.weekendHoliday} onChange={x => change(r, { weekendHoliday: Number(x) || 0 })} /></Table.Td>
                      </>
                    ) : (
                      <>
                        <Table.Td ta="right">{r.weekday}</Table.Td>
                        <Table.Td ta="right">{r.weekendHoliday}</Table.Td>
                      </>
                    )}
                    <Table.Td ta="right">
                      <Tooltip label={`${r.publishedWeekday + r.publishedWeekendHoliday} from published rotas, ${r.total - r.publishedWeekday - r.publishedWeekendHoliday} entered by admin`}>
                        <Text span fw={500}>{v.weekday + v.weekendHoliday}</Text>
                      </Tooltip>
                    </Table.Td>
                    {duty === 'Second' && (editing
                      ? <Table.Td><NumberInput size="xs" min={0} value={v.dayCallWeeks} onChange={x => change(r, { dayCallWeeks: Number(x) || 0 })} /></Table.Td>
                      : <Table.Td ta="right">
                          <Tooltip label={`${r.publishedDayCallWeeks} from published rotas, ${r.dayCallWeeks - r.publishedDayCallWeeks} entered by admin`}>
                            <Text span size="sm">{r.dayCallWeeks}</Text>
                          </Tooltip>
                        </Table.Td>)}
                  </Table.Tr>
                )
              })}
            </Table.Tbody>
            <Table.Tfoot>
              <Table.Tr>
                <Table.Th colSpan={2}>{rows.length} officers</Table.Th>
                <Table.Th ta="right">{sums.weekday}</Table.Th>
                <Table.Th ta="right">{sums.weekend}</Table.Th>
                <Table.Th ta="right">{sums.weekday + sums.weekend}</Table.Th>
                {duty === 'Second' && <Table.Th ta="right">{rows.reduce((t, r) => t + valueOf(r).dayCallWeeks, 0)}</Table.Th>}
              </Table.Tr>
            </Table.Tfoot>
          </Table>
        </Table.ScrollContainer>
      </Paper>
    </Stack>
  )
}
