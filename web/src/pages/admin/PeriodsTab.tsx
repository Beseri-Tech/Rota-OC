import {
  ActionIcon, Badge, Button, Checkbox, Group, Menu, Modal, NumberInput, Paper, SegmentedControl, Select, SimpleGrid, Stack, Switch, Table, Text, TextInput,
  Title,
} from '@mantine/core'
import { DatePickerInput, DateTimePicker } from '@mantine/dates'
import { modals } from '@mantine/modals'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IconCalendarEvent, IconCalendarPlus, IconCoins, IconCopy, IconDeviceFloppy, IconDots, IconDownload, IconEdit, IconLock,
  IconLockOpen, IconPlus, IconTrash,
} from '@tabler/icons-react'
import { useState } from 'react'
import { api, DUTIES, type Duty, type IsoDate, type Period, type PeriodDay, type PeriodDayKind, type PointsRow, type UpsertPeriod } from '../../api'
import { ErrorBox, Loading, StatusBadge } from '../../components/common'
import { DUTY_LABEL, notifyError, notifyOk } from '../../lib'
import { formatLong, formatMoment, formatWeekday, isFuture, todayIso } from '../../dates'
import { isManualRota, useDuty, useMe } from '../../auth'

export function PeriodsTab() {
  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
      <Periods />
      <Stack gap="lg">
        <Holidays />
        <PeakDays />
      </Stack>
    </SimpleGrid>
  )
}

function Periods() {
  const qc = useQueryClient()
  const { duty } = useDuty()
  const manual = isManualRota(useMe().data, duty)
  const allPeriods = useQuery({ queryKey: ['admin', 'periods'], queryFn: api.admin.periods })
  const periods = { ...allPeriods, data: allPeriods.data?.filter(p => p.duty === duty) }
  const [editing, setEditing] = useState<{ id: string | null; value: UpsertPeriod } | null>(null)
  const [pointsFor, setPointsFor] = useState<Period | null>(null)
  const [daysFor, setDaysFor] = useState<Period | null>(null)

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'periods'] })
    qc.invalidateQueries({ queryKey: ['admin', 'periodDays'] })
    qc.invalidateQueries({ queryKey: ['periods'] })
    qc.invalidateQueries({ queryKey: ['holidays'] })
  }
  const action = useMutation({
    mutationFn: async ({ kind, id }: { kind: 'lock' | 'unlock' | 'delete'; id: string }) => {
      if (kind === 'lock') await api.admin.lock(id)
      else if (kind === 'unlock') await api.admin.unlock(id)
      else await api.admin.deletePeriod(id)
    },
    onSuccess: refresh,
    onError: e => notifyError(e),
  })

  const setManual = useMutation({
    mutationFn: (on: boolean) => api.admin.setManualRota(duty, on),
    onSuccess: (_, on) => {
      qc.invalidateQueries({ queryKey: ['me'] })
      notifyOk(on ? `You now assign the ${DUTY_LABEL[duty]} rota by hand.` : `The ${DUTY_LABEL[duty]} rota uses leave entry and the generator again.`)
    },
    onError: e => notifyError(e),
  })

  if (periods.isLoading) return <Loading />
  if (periods.error) return <ErrorBox error={periods.error} />

  return (
    <Paper className="panel" p="md">
      <Group justify="space-between" mb="sm">
        <Title order={4}>{DUTY_LABEL[duty]} periods</Title>
        <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing({ id: null, value: { ...nextPeriod(periods.data!), duty } })}>
          New period
        </Button>
      </Group>
      <Text size="sm" c="dimmed" mb="sm">
        {manual
          ? <>This rota is assigned by hand: there is no leave entry, and a new period starts as a blank rota. Assign people under <b>Generate rota</b>, then publish.</>
          : <>People can enter leave while a period is <b>Open</b> (until its deadline). Lock it to freeze leave, then generate the rota.</>}
      </Text>
      {(duty === 'Second' || duty === 'Dsa') && (
        <Switch mb="md" label="Assign this rota by hand" checked={manual} disabled={setManual.isPending}
          description={`Until every ${duty === 'Dsa' ? 'DSA' : 'second caller'} has an account. Turn it off to go back to leave entry and the generator; rotas already made stay as they are.`}
          onChange={e => {
            const on = e.currentTarget.checked
            modals.openConfirmModal({
              title: on ? `Assign the ${DUTY_LABEL[duty]} rota by hand?` : `Use leave entry and the generator for the ${DUTY_LABEL[duty]} rota?`,
              children: <Text size="sm">{on
                ? 'Leave entry is hidden for the people on this rota, and new periods start as a blank rota for you to fill in. You can switch back any time.'
                : 'New periods open for leave and the people on this rota are told. Periods you already made stay closed until you reopen them for leave.'}</Text>,
              labels: { confirm: on ? 'Assign by hand' : 'Use the generator', cancel: 'Cancel' },
              onConfirm: () => setManual.mutate(on),
            })
          }} />
      )}
      <Table.ScrollContainer minWidth={560}>
      <Table highlightOnHover style={{ fontVariantNumeric: 'tabular-nums' }}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th fw={500} c="var(--text-2)">Name</Table.Th>
            <Table.Th fw={500} c="var(--text-2)">Dates</Table.Th>
            <Table.Th fw={500} c="var(--text-2)">Deadline</Table.Th>
            <Table.Th fw={500} c="var(--text-2)">Status</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {periods.data!.map(p => (
            <Table.Tr key={p.id}>
              <Table.Td fw={500}>{p.name}</Table.Td>
              <Table.Td>{formatLong(p.startDate)} – {formatLong(p.endDate)}</Table.Td>
              <Table.Td c={p.leaveDeadline && p.leaveDeadline < todayIso() ? 'red' : undefined}>
                {p.leaveDeadline ? formatLong(p.leaveDeadline) : '–'}
              </Table.Td>
              <Table.Td>
                <Group gap={6}>
                  <StatusBadge status={p.status} opensAt={p.opensAt} />
                  {isFuture(p.opensAt) && <Badge color="gray" variant="light">Opens {formatMoment(p.opensAt!)}</Badge>}
                </Group>
              </Table.Td>
              <Table.Td>
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target><ActionIcon variant="subtle" aria-label="Actions"><IconDots size={18} /></ActionIcon></Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item leftSection={<IconEdit size={16} />} onClick={() => setEditing({ id: p.id, value: toUpsert(p) })}>Edit</Menu.Item>
                    {p.status === 'Open' && (
                      <Menu.Item leftSection={<IconLock size={16} />} onClick={() => modals.openConfirmModal({
                        title: `Lock leave for the ${DUTY_LABEL[duty]} rota, ${p.name}?`,
                        children: <Text size="sm">People won't be able to change their leave. You can reopen it later.</Text>,
                        labels: { confirm: 'Lock', cancel: 'Cancel' },
                        onConfirm: () => action.mutate({ kind: 'lock', id: p.id }),
                      })}>
                        Lock leave
                      </Menu.Item>
                    )}
                    {p.status === 'Locked' && !manual && (
                      <Menu.Item leftSection={<IconLockOpen size={16} />} onClick={() => action.mutate({ kind: 'unlock', id: p.id })}>
                        Reopen for leave
                      </Menu.Item>
                    )}
                    <Menu.Item leftSection={<IconCalendarEvent size={16} />} onClick={() => setDaysFor(p)}>
                      Holidays and peak days
                    </Menu.Item>
                    <Menu.Item leftSection={<IconCoins size={16} />} onClick={() => setPointsFor(p)}>Leave points</Menu.Item>
                    <Menu.Item leftSection={<IconDownload size={16} />} component="a" href={api.admin.exports.leave(p.id)}>
                      Leave sheet (Excel)
                    </Menu.Item>
                    <Menu.Divider />
                    <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => modals.openConfirmModal({
                      title: `Delete ${p.name} from the ${DUTY_LABEL[duty]} rota?`,
                      children: <Text size="sm">Rota drafts for this period are deleted too. People's leave is kept.</Text>,
                      labels: { confirm: 'Delete', cancel: 'Cancel' },
                      confirmProps: { color: 'red' },
                      onConfirm: () => action.mutate({ kind: 'delete', id: p.id }),
                    })}>
                      Delete
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      </Table.ScrollContainer>
      {periods.data!.length === 0 && <Text size="sm" c="dimmed" ta="center" py="md">No periods yet.</Text>}

      {editing && <PeriodModal editing={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      {pointsFor && <PointsModal period={pointsFor} onClose={() => setPointsFor(null)} />}
      {daysFor && <PeriodDaysModal period={daysFor} onClose={() => setDaysFor(null)} />}
    </Paper>
  )
}

const toUpsert = (p: Period): UpsertPeriod =>
  ({ name: p.name, startDate: p.startDate, endDate: p.endDate, leaveDeadline: p.leaveDeadline, pointsBudget: p.pointsBudget, excludedPersonIds: p.excludedPersonIds ?? [], opensAt: isFuture(p.opensAt) ? p.opensAt : null, duty: p.duty })

/** Who used how many leave points, with per-officer top-ups for this period. */
function PointsModal({ period, onClose }: { period: Period; onClose: () => void }) {
  const rows = useQuery({ queryKey: ['admin', 'points', period.id], queryFn: () => api.admin.points(period.id) })
  return (
    <Modal opened onClose={onClose} title={`Leave points – ${period.name}`} size="xl">
      {rows.isLoading && <Loading />}
      {rows.error && <ErrorBox error={rows.error} />}
      {rows.data && (
        <Stack>
          <Text size="sm" c="dimmed">
            Everyone gets {rows.data[0]?.budget ?? 0} points (weekend 1, public holiday 2, peak day 1) and{' '}
            {rows.data[0]?.weekdayAllowance ?? 0} free weekdays. Give extra points for outstation, family matters and similar.
            * Reduced for confirmed leave by the share of the period it covers (hover for details).
          </Text>
          <Table.ScrollContainer minWidth={700}>
            <Table verticalSpacing={4} style={{ fontVariantNumeric: 'tabular-nums' }}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th fw={500} c="var(--text-2)">Person</Table.Th>
                  <Table.Th ta="right" fw={500} c="var(--text-2)">Points used</Table.Th>
                  <Table.Th ta="right" fw={500} c="var(--text-2)">Weekdays</Table.Th>
                  <Table.Th fw={500} c="var(--text-2)">Extra points</Table.Th>
                  <Table.Th fw={500} c="var(--text-2)">Reason</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.data.map(r => <PointsRowEditor key={r.personId} periodId={period.id} row={r} />)}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Stack>
      )}
    </Modal>
  )
}

function PointsRowEditor({ periodId, row }: { periodId: string; row: PointsRow }) {
  const qc = useQueryClient()
  const [extra, setExtra] = useState(row.extra)
  const [reason, setReason] = useState(row.reason ?? '')
  const save = useMutation({
    mutationFn: () => api.admin.grantPoints(periodId, row.personId, extra, reason.trim() || null),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin', 'points', periodId] }); notifyOk(`${row.name}: extra points saved.`) },
    onError: e => notifyError(e),
  })
  const total = row.budget + row.extra + row.reward - row.pointsDeducted
  const allowance = row.weekdayAllowance - row.weekdaysDeducted
  const deduction = row.confirmedDays > 0
    ? `Confirmed leave ${row.confirmedDays} day(s): −${row.pointsDeducted} point(s), −${row.weekdaysDeducted} weekday(s)` : undefined
  const rewardNote = row.reward > 0 ? `Includes +${row.reward} reward for ${row.rewardDetail} in ${row.rewardFrom}` : undefined
  const changed = extra !== row.extra || (reason.trim() || null) !== row.reason

  return (
    <Table.Tr>
      <Table.Td fw={500}>{row.name} <Text span size="xs" c="dimmed">{row.code}</Text></Table.Td>
      <Table.Td ta="right" c={row.pointsUsed > total ? 'red' : undefined} title={[rewardNote, deduction].filter(Boolean).join('. ') || undefined}>
        {row.pointsUsed} / {total}{(deduction || rewardNote) && ' *'}
      </Table.Td>
      <Table.Td ta="right" c={row.weekdaysUsed > allowance ? 'red' : undefined} title={deduction}>
        {row.weekdaysUsed} / {allowance}{deduction && ' *'}
      </Table.Td>
      <Table.Td w={110}><NumberInput size="xs" min={0} max={100} value={extra} onChange={v => setExtra(Number(v) || 0)} /></Table.Td>
      <Table.Td><TextInput size="xs" placeholder="e.g. outstation" value={reason} maxLength={200}
        onChange={e => setReason(e.currentTarget.value)} /></Table.Td>
      <Table.Td w={40}>
        <ActionIcon variant="subtle" aria-label="Save extra points" disabled={!changed} loading={save.isPending} onClick={() => save.mutate()}>
          <IconDeviceFloppy size={16} />
        </ActionIcon>
      </Table.Td>
    </Table.Tr>
  )
}

/** An ISO instant as the picker's local "YYYY-MM-DD HH:mm:ss" text. */
function toPickerValue(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`
}

/** Suggest the quarter after the latest period. */
function nextPeriod(periods: Period[]): UpsertPeriod {
  const latest = [...periods].sort((a, b) => b.endDate.localeCompare(a.endDate))[0]
  const start = latest ? new Date(`${latest.endDate}T00:00:00Z`) : new Date()
  if (latest) start.setUTCDate(start.getUTCDate() + 1)
  const s = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1))
  const e = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 3, 0))
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  const name = `${s.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })}–${e.toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}`
  return { name, startDate: iso(s), endDate: iso(e), leaveDeadline: null, pointsBudget: null }
}

function PeriodModal({ editing, onClose, onSaved }: {
  editing: { id: string | null; value: UpsertPeriod }; onClose: () => void; onSaved: () => void
}) {
  const [v, setV] = useState(editing.value)
  const [minDate] = useState(() => new Date())
  // The picker's own range, which is half-done between the first and second click.
  // Filling the missing end with the start would make it a finished one-day range,
  // and the next click would start a new range instead of choosing the end date.
  const [range, setRange] = useState<[IsoDate | null, IsoDate | null]>([editing.value.startDate, editing.value.endDate])
  // Inclusive count of days in the picked range; null until both ends are chosen.
  const totalDays = range[0] && range[1]
    ? Math.round((Date.parse(`${range[1]}T00:00:00Z`) - Date.parse(`${range[0]}T00:00:00Z`)) / 86400000) + 1
    : null
  const people = useQuery({ queryKey: ['admin', 'people'], queryFn: api.admin.people })
  const onCall = (people.data ?? []).filter(x => x.status === 'OnCall' && x.onRota && x.duty === (v.duty ?? 'Primary'))
  const me = useMe().data
  const myDuties = me?.duties ?? DUTIES
  const left = new Set(v.excludedPersonIds ?? [])
  const toggle = (id: string, included: boolean) => {
    const next = new Set(left)
    if (included) next.delete(id); else next.add(id)
    setV({ ...v, excludedPersonIds: [...next] })
  }
  const save = useMutation({
    mutationFn: () => (editing.id ? api.admin.updatePeriod(editing.id, v) : api.admin.createPeriod(v)),
    onSuccess: () => { onSaved(); onClose(); notifyOk(`${v.name} saved.`) },
  })

  return (
    <Modal opened onClose={onClose} title={editing.id ? 'Edit period' : 'New rota period'}>
      <form onSubmit={e => { e.preventDefault(); save.mutate() }}>
        <Stack>
          {myDuties.length > 1 && (
            <Select label="Rota" allowDeselect={false} disabled={!!editing.id}
              description={editing.id ? 'A period stays on its rota.' : 'Each rota has its own periods; their dates may overlap other rotas’.'}
              data={myDuties.map(d => ({ value: d, label: DUTY_LABEL[d] }))} value={v.duty ?? 'Primary'}
              onChange={d => setV({ ...v, duty: d as Duty, excludedPersonIds: [] })} />
          )}
          <TextInput label="Name" required value={v.name} onChange={e => setV({ ...v, name: e.currentTarget.value })} />
          <DatePickerInput
            type="range"
            label={
              <Group gap="xs" component="span" display="inline-flex">
                <span>Dates</span>
                {totalDays !== null && (
                  <Badge size="sm" variant="light" color="gray" aria-live="polite">{totalDays} {totalDays === 1 ? 'day' : 'days'}</Badge>
                )}
              </Group>
            }
            required
            value={range}
            onChange={r => {
              const [a, b] = r as [IsoDate | null, IsoDate | null]
              setRange([a, b])
              if (a && b) setV({ ...v, startDate: a, endDate: b })
            }}
            error={range[0] && !range[1] ? 'Pick the end date' : undefined}
            valueFormat="D MMM YYYY"
            numberOfColumns={2}
          />
          {!isManualRota(me, v.duty ?? 'Primary') && <>
          <DatePickerInput
            label="Leave deadline"
            description="Last day people can edit their leave. Leave empty to keep it open until you lock it."
            value={v.leaveDeadline}
            onChange={d => setV({ ...v, leaveDeadline: (d as string | null) ?? null })}
            valueFormat="D MMM YYYY"
            clearable
          />
          {(!editing.id || isFuture(editing.value.opensAt)) && (
            <DateTimePicker
              label="Open to people at"
              description={editing.id
                ? "People are told this time and can't enter leave until then. Clear it to open now. Uses your device's time."
                : "Leave empty to open now. Or pick a time: people are told (in the app and by email) when it opens, see a countdown, and can enter leave from then. Uses your device's time."}
              placeholder="Open now"
              value={v.opensAt ? toPickerValue(v.opensAt) : null}
              onChange={x => setV({ ...v, opensAt: x ? new Date(String(x).replace(' ', 'T')).toISOString() : null })}
              valueFormat="D MMM YYYY, h:mm A"
              minDate={minDate}
              clearable
            />
          )}
          <NumberInput
            label="Leave points per person"
            description="Leave empty for automatic: 30% of the period's weekend, public holiday and peak days."
            placeholder="Automatic"
            min={0}
            max={100}
            value={v.pointsBudget ?? ''}
            onChange={x => setV({ ...v, pointsBudget: x === '' ? null : Number(x) })}
          />
          <Stack gap={4}>
            <Group justify="space-between">
              <Text size="sm" fw={500}>
                People in this rota ({onCall.filter(x => !left.has(x.id)).length} of {onCall.length})
              </Text>
              <Group gap="xs">
                <Button size="compact-xs" variant="subtle" onClick={() => setV({ ...v, excludedPersonIds: [] })}>All</Button>
                <Button size="compact-xs" variant="subtle" onClick={() => setV({ ...v, excludedPersonIds: onCall.map(x => x.id) })}>None</Button>
              </Group>
            </Group>
            <Text size="xs" c="dimmed">Untick someone to leave them out: no shift is generated for them and they are not asked for leave.</Text>
            {people.isLoading && <Loading />}
            {people.error && <ErrorBox error={people.error} />}
            <Stack gap={6} mah={240} style={{ overflowY: 'auto' }} p="xs" bd="1px solid var(--mantine-color-default-border)">
              {onCall.map(x => (
                <Checkbox key={x.id} label={`${x.name} (${x.code})`} checked={!left.has(x.id)} onChange={e => toggle(x.id, e.currentTarget.checked)} />
              ))}
              {people.data && onCall.length === 0 && <Text size="sm" c="dimmed">Nobody is on call.</Text>}
            </Stack>
          </Stack>
          </>}
          {save.error && <Text c="red" size="sm">{save.error.message}</Text>}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending} disabled={!range[0] || !range[1] || onCall.length - onCall.filter(x => left.has(x.id)).length === 0}>Save</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

function Holidays() {
  const qc = useQueryClient()
  const holidays = useQuery({ queryKey: ['admin', 'holidays'], queryFn: api.admin.holidays })
  const [date, setDate] = useState<IsoDate | null>(null)
  const [name, setName] = useState('')
  const [bulkOpen, setBulkOpen] = useState(false)

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'holidays'] })
  const add = useMutation({
    mutationFn: () => api.admin.upsertHoliday({ date: date!, name: name.trim() || 'Public holiday' }),
    onSuccess: () => { refresh(); setDate(null); setName('') },
    onError: e => notifyError(e),
  })
  const remove = useMutation({
    mutationFn: (d: IsoDate) => api.admin.deleteHoliday(d),
    onSuccess: refresh,
    onError: e => notifyError(e),
  })

  if (holidays.isLoading) return <Loading />
  if (holidays.error) return <ErrorBox error={holidays.error} />

  return (
    <Paper className="panel" p="md">
      <Group justify="space-between" mb="sm">
        <Title order={4}>Public holidays (master list)</Title>
        <Button variant="default" leftSection={<IconCalendarPlus size={16} />} onClick={() => setBulkOpen(true)}>Add several</Button>
      </Group>
      <Text size="sm" c="dimmed" mb="sm">
        Public holidays count as weekend shifts when balancing the rota. New periods start with the holidays in their dates;
        to change one period, use its menu → <b>Holidays and peak days</b>.
      </Text>
      <Group align="flex-end" mb="md" wrap="wrap">
        <DatePickerInput label="Date" value={date} onChange={d => setDate(d as string | null)} valueFormat="D MMM YYYY" w={160} clearable />
        <TextInput label="Name" placeholder="e.g. Deepavali" value={name} onChange={e => setName(e.currentTarget.value)} w={200} />
        <Button onClick={() => add.mutate()} disabled={!date} loading={add.isPending}>Add</Button>
      </Group>
      <Table>
        <Table.Tbody>
          {holidays.data!.map(h => (
            <Table.Tr key={h.date}>
              <Table.Td w={170}>{formatWeekday(h.date)} {h.date.slice(0, 4)}</Table.Td>
              <Table.Td>{h.name}</Table.Td>
              <Table.Td w={40}>
                <ActionIcon variant="subtle" color="gray" aria-label="Delete" onClick={() => remove.mutate(h.date)}>
                  <IconTrash size={16} />
                </ActionIcon>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {holidays.data!.length === 0 && <Text size="sm" c="dimmed" ta="center" py="md">No holidays yet.</Text>}
      <BulkHolidays opened={bulkOpen} onClose={() => setBulkOpen(false)} onSaved={refresh} />
    </Paper>
  )
}

/** Busy weekdays (e.g. eve of Raya): leave costs a point, but they stay ordinary weekdays for the rota. */
function PeakDays() {
  const qc = useQueryClient()
  const peaks = useQuery({ queryKey: ['admin', 'peakDays'], queryFn: api.admin.peakDays })
  const [date, setDate] = useState<IsoDate | null>(null)
  const [name, setName] = useState('')

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'peakDays'] })
  const add = useMutation({
    mutationFn: () => api.admin.upsertPeakDay({ date: date!, name: name.trim() || 'Peak day' }),
    onSuccess: () => { refresh(); setDate(null); setName('') },
    onError: e => notifyError(e),
  })
  const remove = useMutation({
    mutationFn: (d: IsoDate) => api.admin.deletePeakDay(d),
    onSuccess: refresh,
    onError: e => notifyError(e),
  })

  if (peaks.isLoading) return <Loading />
  if (peaks.error) return <ErrorBox error={peaks.error} />

  return (
    <Paper className="panel" p="md">
      <Title order={4} mb="sm">Peak days (master list)</Title>
      <Text size="sm" c="dimmed" mb="sm">
        Weekdays many people want off, like the eve of Raya. Leave on them costs a point, like a weekend.
        New periods start with the peak days in their dates.
      </Text>
      <Group align="flex-end" mb="md" wrap="wrap">
        <DatePickerInput label="Date" value={date} onChange={d => setDate(d as string | null)} valueFormat="D MMM YYYY" w={160} clearable />
        <TextInput label="Name" placeholder="e.g. Eve of Raya" value={name} onChange={e => setName(e.currentTarget.value)} w={200} />
        <Button onClick={() => add.mutate()} disabled={!date} loading={add.isPending}>Add</Button>
      </Group>
      <Table>
        <Table.Tbody>
          {peaks.data!.map(h => (
            <Table.Tr key={h.date}>
              <Table.Td w={170}>{formatWeekday(h.date)} {h.date.slice(0, 4)}</Table.Td>
              <Table.Td>{h.name}</Table.Td>
              <Table.Td w={40}>
                <ActionIcon variant="subtle" color="gray" aria-label="Delete" onClick={() => remove.mutate(h.date)}>
                  <IconTrash size={16} />
                </ActionIcon>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {peaks.data!.length === 0 && <Text size="sm" c="dimmed" ta="center" py="md">No peak days yet.</Text>}
    </Paper>
  )
}

/** One period's own holidays and peak days: started from the master lists, then changed for this period only. */
function PeriodDaysModal({ period, onClose }: { period: Period; onClose: () => void }) {
  const qc = useQueryClient()
  const key = ['admin', 'periodDays', period.id]
  const days = useQuery({ queryKey: key, queryFn: () => api.admin.periodDays(period.id) })
  const [date, setDate] = useState<IsoDate | null>(null)
  const [kind, setKind] = useState<PeriodDayKind>('Holiday')
  const [name, setName] = useState('')

  const refresh = () => {
    qc.invalidateQueries({ queryKey: key })
    qc.invalidateQueries({ queryKey: ['holidays'] })
    qc.invalidateQueries({ queryKey: ['leaveRules'] })
    qc.invalidateQueries({ queryKey: ['overview'] })
  }
  const add = useMutation({
    mutationFn: () => api.admin.upsertPeriodDay(period.id, { date: date!, kind, name: name.trim() }),
    onSuccess: () => { refresh(); setDate(null); setName('') },
    onError: e => notifyError(e),
  })
  const remove = useMutation({
    mutationFn: (d: PeriodDay) => api.admin.deletePeriodDay(period.id, d),
    onSuccess: refresh,
    onError: e => notifyError(e),
  })
  const copy = useMutation({
    mutationFn: () => api.admin.copyMasterDays(period.id),
    onSuccess: r => { refresh(); notifyOk(r.added ? `${r.added} day(s) added from the master lists.` : 'Nothing missing from the master lists.') },
    onError: e => notifyError(e),
  })

  return (
    <Modal opened onClose={onClose} size="lg" title={`Holidays and peak days: ${period.name}`}>
      <Text size="sm" c="dimmed" mb="sm">
        Only this period uses these days; the master lists and other periods stay as they are.
        Rota drafts made before a change keep the old days, so generate a new draft afterwards.
      </Text>
      <SegmentedControl value={kind} onChange={v => setKind(v as PeriodDayKind)} mb="xs"
        data={[{ value: 'Holiday', label: 'Public holiday' }, { value: 'Peak', label: 'Peak day' }]} />
      <Group align="flex-end" mb="md" wrap="wrap">
        <DatePickerInput label="Date" value={date} onChange={d => setDate(d as string | null)} valueFormat="D MMM YYYY" w={150}
          minDate={period.startDate} maxDate={period.endDate} defaultDate={period.startDate} clearable />
        <TextInput label="Name" placeholder={kind === 'Holiday' ? 'e.g. Deepavali' : 'e.g. Eve of Raya'} value={name}
          onChange={e => setName(e.currentTarget.value)} w={180} />
        <Button onClick={() => add.mutate()} disabled={!date} loading={add.isPending}>Add</Button>
      </Group>
      {days.isLoading ? <Loading /> : days.error ? <ErrorBox error={days.error} /> : (
        <>
          <Table>
            <Table.Tbody>
              {days.data!.map(d => (
                <Table.Tr key={`${d.kind}-${d.date}`}>
                  <Table.Td w={150}>{formatWeekday(d.date)}</Table.Td>
                  <Table.Td w={160}>
                    <Badge variant="light" color={d.kind === 'Holiday' ? 'green' : 'gray'}>
                      {d.kind === 'Holiday' ? 'Public holiday' : 'Peak day'}
                    </Badge>
                  </Table.Td>
                  <Table.Td>{d.name}</Table.Td>
                  <Table.Td w={40}>
                    <ActionIcon variant="subtle" color="gray" aria-label="Delete" onClick={() => remove.mutate(d)}>
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          {days.data!.length === 0 && <Text size="sm" c="dimmed" ta="center" py="md">No holidays or peak days in this period.</Text>}
        </>
      )}
      <Group justify="space-between" mt="md">
        <Button variant="default" leftSection={<IconCopy size={16} />} onClick={() => copy.mutate()} loading={copy.isPending}>
          Add missing from master lists
        </Button>
        <Button variant="default" onClick={onClose}>Close</Button>
      </Group>
    </Modal>
  )
}

function BulkHolidays({ opened, onClose, onSaved }: { opened: boolean; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState('')
  const [name, setName] = useState('')
  const add = useMutation({
    mutationFn: () => api.admin.bulkHolidays(text, todayIso(), name),
    onSuccess: r => { onSaved(); onClose(); setText(''); notifyOk(`${r.added} holiday(s) added.`) },
  })
  return (
    <Modal opened={opened} onClose={onClose} title="Add several holidays">
      <Stack>
        <TextInput label="Dates" description="Day/month, e.g. 20/10, 25/12, 1/1/2027" value={text} onChange={e => setText(e.currentTarget.value)} />
        <TextInput label="Name (optional)" value={name} onChange={e => setName(e.currentTarget.value)} />
        {add.error && <Text c="red" size="sm">{add.error.message}</Text>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button onClick={() => add.mutate()} disabled={!text.trim()} loading={add.isPending}>Add</Button>
        </Group>
      </Stack>
    </Modal>
  )
}
