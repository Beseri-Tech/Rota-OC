import {
  Alert, Badge, Button, Collapse, Group, List, ScrollArea, Modal, NumberInput, Paper, SegmentedControl, Select, Stack, Table, Text, Title, Tooltip,
} from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { modals } from '@mantine/modals'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IconAlertTriangle, IconArrowsExchange, IconChevronDown, IconChevronUp, IconDownload, IconEye, IconEyeOff, IconFileText, IconLock, IconLockOpen, IconTrash, IconWand,
} from '@tabler/icons-react'
import { useMemo, useState } from 'react'
import { api, type Period, type RotaDay, type RunDetail } from '../../api'
import { ErrorBox, Loading, StatusBadge } from '../../components/common'
import { defaultPeriod, DUTY_LABEL, notifyError, notifyOk, pick, SLOT_LABEL } from '../../lib'
import { RotaCalendar } from '../../components/RotaCalendar'
import { formatLong, formatWeekday } from '../../dates'
import { isManualRota, useDuty, useMe } from '../../auth'

export function RotaTab() {
  const qc = useQueryClient()
  const { duty } = useDuty()
  const manual = isManualRota(useMe().data, duty)
  const allPeriods = useQuery({ queryKey: ['admin', 'periods'], queryFn: api.admin.periods })
  const periods = { ...allPeriods, data: allPeriods.data?.filter(p => p.duty === duty) }
  const [chosenPeriodId, setPeriodId] = useState<string | null>(null)
  const [chosenRunId, setRunId] = useState<string | null>(null)
  const [seed, setSeed] = useState<number | ''>('')

  const period = pick(periods.data, chosenPeriodId, defaultPeriod(periods.data, p => p.status !== 'Published'))
  const periodId = period?.id ?? null
  const runs = useQuery({ queryKey: ['admin', 'runs', periodId], queryFn: () => api.admin.runs(periodId!), enabled: !!periodId })
  const runId = pick(runs.data, chosenRunId, runs.data?.find(r => r.isPublished) ?? runs.data?.[0])?.id ?? null

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ['admin'] })
    qc.invalidateQueries({ queryKey: ['periods'] })
    qc.invalidateQueries({ queryKey: ['rota'] })
  }

  const lock = useMutation({
    mutationFn: () => api.admin.lock(periodId!),
    onSuccess: () => { refreshAll(); notifyOk('Leave is locked. You can generate the rota now.', 'Locked') },
    onError: e => notifyError(e),
  })
  const unlock = useMutation({
    mutationFn: () => api.admin.unlock(periodId!),
    onSuccess: () => { refreshAll(); notifyOk('Leave is open again. People can change their leave.', 'Reopened') },
    onError: e => notifyError(e),
  })
  const generate = useMutation({
    mutationFn: () => api.admin.generate(periodId!, seed === '' ? undefined : seed),
    onSuccess: d => {
      qc.setQueryData(['admin', 'run', d.run.id], d)
      qc.invalidateQueries({ queryKey: ['admin', 'runs', periodId] })
      setRunId(d.run.id)
      notifyOk(d.run.seed ? `Draft created (seed ${d.run.seed}).` : 'Blank draft created: click a day to pick who is on.', 'Draft created')
    },
    onError: e => notifyError(e, 'Could not generate'),
  })

  if (periods.isLoading) return <Loading />
  if (periods.error) return <ErrorBox error={periods.error} />
  if (!periods.data?.length) return <Alert title="No periods">Create a {DUTY_LABEL[duty].toLowerCase()} period on the “Periods & holidays” tab first.</Alert>

  return (
    <Stack gap="md">
      <Paper className="panel" p="md">
        <Group justify="space-between" align="flex-end" wrap="wrap">
          <Group align="flex-end" wrap="wrap">
            <Select
              label="Rota period"
              data={periods.data.map(p => ({ value: p.id, label: `${p.name} (${p.status})` }))}
              value={periodId}
              onChange={v => { setPeriodId(v); setRunId(null) }}
              allowDeselect={false}
              w={260}
            />
            {period && (
              <Stack gap={2}>
                <StatusBadge status={period.status} />
                <Text size="xs" c="dimmed">{formatLong(period.startDate)} – {formatLong(period.endDate)}</Text>
              </Stack>
            )}
          </Group>
          {period && (
            <Group align="flex-end" wrap="wrap">
              {period.status === 'Open' ? (
                <Button variant="default" leftSection={<IconLock size={16} />} loading={lock.isPending} onClick={() => modals.openConfirmModal({
                  title: `Lock leave for ${period.name}?`,
                  children: <Text size="sm">People won't be able to change their leave. You can reopen it later from here or from “Periods & holidays”.</Text>,
                  labels: { confirm: 'Lock', cancel: 'Cancel' },
                  onConfirm: () => lock.mutate(),
                })}>
                  Lock leave to generate
                </Button>
              ) : (
                <>
                  {period.status === 'Locked' && !manual && (
                    <Button variant="default" leftSection={<IconLockOpen size={16} />} loading={unlock.isPending} onClick={() => modals.openConfirmModal({
                      title: `Reopen leave for ${period.name}?`,
                      children: <Text size="sm">People will be able to change their leave again. You will need to generate a new draft afterwards.</Text>,
                      labels: { confirm: 'Reopen', cancel: 'Cancel' },
                      onConfirm: () => unlock.mutate(),
                    })}>
                      Reopen for leave
                    </Button>
                  )}
                  {manual ? (
                    // Assigned by hand: the period comes with a blank draft; this makes another.
                    runs.data?.length === 0 && <Button leftSection={<IconWand size={16} />} loading={generate.isPending} onClick={() => generate.mutate()}>
                      Start blank draft
                    </Button>
                  ) : (
                    <>
                      <NumberInput label="Seed (optional)" description="Same seed = same rota" value={seed}
                        onChange={v => setSeed(v === '' ? '' : Number(v))} w={150} allowDecimal={false} />
                      <Button leftSection={<IconWand size={16} />} loading={generate.isPending} onClick={() => generate.mutate()}>
                        Generate draft
                      </Button>
                    </>
                  )}
                </>
              )}
            </Group>
          )}
        </Group>
      </Paper>

      {runs.data && runs.data.length > 0 && (
        <Group gap="xs" wrap="wrap">
          <Text size="sm" fw={500}>Drafts</Text>
          {runs.data.map((r, i) => (
            <Button
              key={r.id}
              size="xs"
              variant={r.id === runId ? 'light' : 'default'}
              color={r.id === runId ? 'brand' : 'gray'}
              onClick={() => setRunId(r.id)}
            >
              #{runs.data.length - i}{r.isPublished ? ' published' : r.isInReview ? ' in review' : ''} ({r.unassigned} gaps, {r.consecutivePairs} back-to-back)
            </Button>
          ))}
        </Group>
      )}

      {period && runId && <RunView runId={runId} period={period} manual={manual} onChanged={refreshAll} onDeleted={() => setRunId(null)} />}
      {period && period.status !== 'Open' && runs.data?.length === 0 && (
        <Alert title="No drafts yet">Press “{manual ? 'Start blank draft' : 'Generate draft'}” to create the rota for {period.name}.</Alert>
      )}
    </Stack>
  )
}

function RunView({ runId, period, manual, onChanged, onDeleted }: {
  runId: string; period: Period; manual: boolean; onChanged: () => void; onDeleted: () => void
}) {
  const qc = useQueryClient()
  const detail = useQuery({ queryKey: ['admin', 'run', runId], queryFn: () => api.admin.run(runId) })
  const [editing, setEditing] = useState<RotaDay | null>(null)
  const [editingPublished, setEditingPublished] = useState<RotaDay | null>(null)

  const [reviewOpen, setReviewOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const act = useMutation({
    mutationFn: (kind: 'publish' | 'unpublish' | 'delete' | 'withdraw') =>
      kind === 'publish' ? api.admin.publish(runId) : kind === 'unpublish' ? api.admin.unpublish(runId)
        : kind === 'withdraw' ? api.admin.withdrawReview(runId) : api.admin.deleteRun(runId),
    onSuccess: (_, kind) => {
      qc.invalidateQueries({ queryKey: ['admin', 'run', runId] })
      onChanged()
      if (kind === 'delete') onDeleted()
      notifyOk(kind === 'publish' ? 'Published: officers are notified and shift totals are updated.'
        : kind === 'unpublish' ? 'Rota hidden; totals rolled back.'
        : kind === 'withdraw' ? 'Back to draft: officers no longer see it and open swap requests are closed.' : 'Draft deleted.')
    },
    onError: e => notifyError(e),
  })

  if (detail.isLoading) return <Loading />
  if (detail.error) return <ErrorBox error={detail.error} />
  const d = detail.data!
  const { run } = d

  return (
    <Stack gap="md">
      <Paper className="panel" p="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs" wrap="wrap">
            {run.isPublished ? <StatusBadge status="Published" /> : run.isInReview ? <StatusBadge status="Review" />
              : <Badge variant="light" color="gray">Draft</Badge>}
            <Badge color={run.unassigned ? 'red' : 'gray'} variant="light">{run.unassigned} unassigned</Badge>
            <Badge color={run.consecutivePairs ? 'yellow' : 'gray'} variant="light">{run.consecutivePairs} back-to-back</Badge>
            <Badge color="gray" variant="light">{run.manualChanges} manual</Badge>
            <Text size="xs" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>Seed {run.seed}, {new Date(run.createdAt).toLocaleString()}</Text>
          </Group>
          <Group gap="xs">
            <Button variant="default" leftSection={<IconDownload size={16} />} component="a" href={api.admin.exports.timetable(run.id)}>
              Timetable (Excel)
            </Button>
            {run.isPublished && (
              <Button variant="default" leftSection={<IconFileText size={16} />} component="a" href={api.admin.exports.report(run.id)}>
                Report (PDF)
              </Button>
            )}
            {run.isPublished ? (
              <Button variant="default" leftSection={<IconEyeOff size={16} />} loading={act.isPending}
                onClick={() => act.mutate('unpublish')}>Unpublish</Button>
            ) : (
              <>
                {run.isInReview ? (
                  <Button variant="default" loading={act.isPending} onClick={() => act.mutate('withdraw')}>Back to draft</Button>
                ) : (
                  <>
                    <Button color="gray" variant="subtle" leftSection={<IconTrash size={16} />} onClick={() => act.mutate('delete')}>Delete draft</Button>
                    {/* No swaps on a rota assigned by hand: it is published straight from the draft. */}
                    {!manual && (
                      <Button variant="default" leftSection={<IconArrowsExchange size={16} />} onClick={() => setReviewOpen(true)}>
                        Send for review
                      </Button>
                    )}
                  </>
                )}
                <Button leftSection={<IconEye size={16} />} loading={act.isPending || checking} onClick={async () => {
                  // The checklist first (the modal sits outside the query provider, so it's fetched here).
                  setChecking(true)
                  const checks = await api.admin.runChecks(run.id).catch(() => null).finally(() => setChecking(false))
                  modals.openConfirmModal({
                    title: `Publish this rota for ${period.name}?`,
                    size: checks?.length ? 'lg' : undefined,
                    children: (
                      <Stack gap="sm">
                        <Text size="sm">
                          Officers are notified, everyone sees it on the Rota page and these shifts count towards each person's totals
                          {run.isInReview ? '. Open swap requests are closed.' : '.'}
                        </Text>
                        {checks === null ? <Text size="sm" c="dimmed">The checks couldn't be loaded; you can still publish.</Text>
                          : checks.length === 0 ? <Text size="sm" c="var(--brand)" fw={500}>Checks: nothing to look at.</Text>
                          : (
                            <div>
                              <Text size="sm" fw={600} mb={4}>Worth a look before publishing ({checks.length})</Text>
                              <List size="sm" spacing={2} style={{ maxHeight: 320, overflowY: 'auto' }}>
                                {checks.map((c, i) => <List.Item key={i}>{c.text}</List.Item>)}
                              </List>
                              <Text size="xs" c="dimmed" mt={6}>These are warnings: you can publish anyway, or cancel and fix them first.</Text>
                            </div>
                          )}
                      </Stack>
                    ),
                    labels: { confirm: checks?.length ? 'Publish anyway' : 'Publish', cancel: 'Cancel' },
                    onConfirm: () => act.mutate('publish'),
                  })
                }}>Publish</Button>
              </>
            )}
          </Group>
        </Group>
        {run.warnings.length > 0 && <GeneratorNotes warnings={run.warnings} attention={!!(run.unassigned || run.consecutivePairs)} />}
      </Paper>

      <Stack gap="md">
        <Paper className="panel" p="md">
          <Group justify="space-between" mb="sm">
            <Title order={5}>Calendar</Title>
            <Text size="xs" c="dimmed">
              {run.isPublished ? 'Click a day to swap two officers or give it to someone else. Only the officers involved are notified.'
                : run.isInReview ? 'Click a day to change it – the officers involved are notified.' : 'Click a day to change who is on call.'}
            </Text>
          </Group>
          <RotaCalendar days={d.days} onDayClick={run.isPublished ? setEditingPublished : setEditing} />
        </Paper>
        <Stats detail={d} />
      </Stack>

      {reviewOpen && <ReviewModal runId={runId} period={period} onClose={() => setReviewOpen(false)} onDone={() => {
        qc.invalidateQueries({ queryKey: ['admin', 'run', runId] })
        onChanged()
      }} />}

      {editingPublished && (
        <PublishedChangeModal day={editingPublished} detail={d} onClose={() => setEditingPublished(null)} onApplied={() => {
          qc.invalidateQueries({ queryKey: ['admin'] })
          qc.invalidateQueries({ queryKey: ['rota'] })
        }} />
      )}

      {editing && (
        <OverrideModal day={editing} detail={d} onClose={() => setEditing(null)}
          onSaved={() => qc.invalidateQueries({ queryKey: ['admin', 'run', runId] })} />
      )}
    </Stack>
  )
}

function GeneratorNotes({ warnings, attention }: { warnings: string[]; attention: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <Alert mt="md" py="xs" color={attention ? 'yellow' : 'gray'} icon={<IconAlertTriangle size={18} />}
      title={
        <Group gap="xs" justify="space-between" wrap="nowrap">
          <Text fw={500} size="sm">Notes from the generator ({warnings.length})</Text>
          <Button size="compact-xs" variant="subtle" color="gray" onClick={() => setOpen(o => !o)}
            rightSection={open ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}>
            {open ? 'Hide' : 'Show all'}
          </Button>
        </Group>
      }>
      {!open && <Text size="sm" lineClamp={1}>{warnings[0]}</Text>}
      <Collapse expanded={open}>
        <ScrollArea.Autosize mah={220} type="auto">
          <List size="sm" spacing={2}>{warnings.map((w, i) => <List.Item key={i}>{w}</List.Item>)}</List>
        </ScrollArea.Autosize>
      </Collapse>
    </Alert>
  )
}

function Stats({ detail }: { detail: RunDetail }) {
  const [sort, setSort] = useState<'name' | 'total' | 'weekend' | 'prior'>('name')
  const dayCalls = detail.stats.some(s => s.dayCallWeeks > 0)
  const rows = useMemo(() => {
    const s = [...detail.stats]
    const key = {
      name: (a: typeof s[0]) => a.name,
      total: (a: typeof s[0]) => -a.total,
      weekend: (a: typeof s[0]) => -a.weekendHoliday,
      prior: (a: typeof s[0]) => (a.priorWeekendHoliday ?? -1) + a.weekendHoliday,
    }[sort]
    return s.sort((a, b) => {
      const x = key(a), y = key(b)
      return typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)
    })
  }, [detail.stats, sort])

  const th = (k: typeof sort, label: string) => (
    <Table.Th style={{ cursor: 'pointer', textAlign: k === 'name' ? undefined : 'right', fontWeight: 500 }} onClick={() => setSort(k)} c={sort === k ? 'brand' : 'var(--text-2)'}>{label}</Table.Th>
  )

  return (
    <Paper className="panel" p="md">
      <Title order={5} mb="sm">Per person</Title>
      <Table.ScrollContainer minWidth={520} mah={640}>
        <Table stickyHeader verticalSpacing={4} fz="sm" style={{ fontVariantNumeric: 'tabular-nums' }}>
          <Table.Thead>
            <Table.Tr>
              {th('name', 'Name')}
              {th('total', 'Shifts')}
              <Table.Th ta="right" fw={500} c="var(--text-2)">Weekday</Table.Th>
              {th('weekend', 'Weekend and PH')}
              {th('prior', 'Prior weekend to after')}
              {dayCalls && <Table.Th ta="right" fw={500} c="var(--text-2)">Day-call weeks</Table.Th>}
              <Table.Th ta="right" fw={500} c="var(--text-2)">Leave</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map(s => (
              <Table.Tr key={s.personId}>
                <Table.Td><Text size="sm" fw={500} lineClamp={1}>{s.name}</Text></Table.Td>
                <Table.Td ta="right">{s.total}</Table.Td>
                <Table.Td ta="right">{s.weekday}</Table.Td>
                <Table.Td ta="right">{s.weekendHoliday}</Table.Td>
                <Table.Td ta="right">
                  {s.priorWeekendHoliday === null
                    ? <Tooltip label="No history – the group average was used"><Text span c="dimmed">? → {s.weekendHoliday}</Text></Tooltip>
                    : `${s.priorWeekendHoliday} → ${s.priorWeekendHoliday + s.weekendHoliday}`}
                </Table.Td>
                {dayCalls && <Table.Td ta="right">{s.dayCallWeeks}</Table.Td>}
                <Table.Td ta="right" c="dimmed">{s.leaveDays}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Paper>
  )
}

/** The slots of a day, which share its tile: OMFS and PAEDS specialist, or the second callers' on-call and day call. */
const SLOT_ORDER = Object.keys(SLOT_LABEL)
const slotsOf = (day: RotaDay, detail: RunDetail) =>
  detail.days.filter(d => d.date === day.date).sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot))
const slotName = (d: RotaDay) => SLOT_LABEL[d.slot] || 'On call'
/** In a department's slot, only that department's people (and whoever holds it now); everyone until the people load. */
function useCanTake() {
  const people = useQuery({ queryKey: ['admin', 'people'], queryFn: api.admin.people }).data
  return (day: RotaDay, personId: string) => {
    if (day.slot === 'OnCall' || !people || personId === day.personId) return true
    return people.find(p => p.id === personId)?.department === (day.slot.endsWith('Omfs') ? 'Omfs' : 'Paeds')
  }
}

/** Officers who can take a date: everyone in the rota, plus on-call officers left out of this period. */
function personChoices(detail: RunDetail) {
  return [
    ...detail.stats.map(s => ({ value: s.personId, label: s.name })),
    ...(detail.others ?? []).map(o => ({ value: o.personId, label: `${o.name} (not in this rota)` })),
  ]
}

/** Change a published rota in place: swap two officers' dates, or give one date to someone else. */
function PublishedChangeModal({ day: clicked, detail, onClose, onApplied }: {
  day: RotaDay; detail: RunDetail; onClose: () => void; onApplied: () => void
}) {
  const [day, setDay] = useState(clicked)
  const canTake = useCanTake()
  const [kind, setKind] = useState<'swap' | 'replace'>('swap')
  const [dateB, setDateB] = useState<string | null>(null)
  const [personId, setPersonId] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])

  const names = new Map(detail.stats.map(s => [s.personId, s.name]))
  const dayOptions = detail.days
    .filter(x => x.slot === day.slot && x.personId && x.personId !== day.personId)
    .map(x => ({ value: x.date, label: `${formatWeekday(x.date)}: ${names.get(x.personId!) ?? x.personName}` }))
  const personOptions = personChoices(detail).filter(o => o.value !== day.personId && canTake(day, o.value))
  const current = day.personId ? names.get(day.personId) ?? day.personName : null
  const ready = kind === 'swap' ? !!dateB : !!personId

  const apply = useMutation({
    mutationFn: (force: boolean) => api.admin.changePublished(detail.run.id, { kind, dateA: day.date, dateB, personId, force, slot: day.slot }),
    onSuccess: r => {
      if (r.applied) {
        onApplied(); onClose()
        notifyOk('Rota updated. Only the officers involved were notified.')
      } else setWarnings(r.warnings)
    },
    onError: e => notifyError(e),
  })

  const slots = slotsOf(day, detail)
  const slotSwitch = slots.length > 1 && (
    <SegmentedControl fullWidth value={day.slot} data={slots.map(s => ({ value: s.slot, label: slotName(s) }))}
      onChange={v => { setDay(slots.find(s => s.slot === v)!); setDateB(null); setPersonId(null); setWarnings([]) }} />
  )

  if (!day.personId) {
    return (
      <Modal opened onClose={onClose} title={formatWeekday(day.date)}>
        <Stack>
          {slotSwitch}
          <Text size="sm">Nobody is on call on this date. Unpublish the rota to assign it.</Text>
        </Stack>
      </Modal>
    )
  }

  return (
    <Modal opened onClose={onClose} title={`Change published rota: ${formatWeekday(day.date)}${day.slot !== 'OnCall' ? `, ${SLOT_LABEL[day.slot]}` : ''}`}>
      <Stack>
        {slotSwitch}
        <Text size="sm">Currently: <b>{current}</b></Text>
        <SegmentedControl value={kind} onChange={v => { setKind(v as 'swap' | 'replace'); setWarnings([]) }}
          data={[{ value: 'swap', label: 'Swap with another date' }, { value: 'replace', label: 'Replace officer' }]} />
        {kind === 'swap' ? (
          <Select label="Swap with" description={`${current} takes that date and the other officer takes ${formatWeekday(day.date)}.`}
            searchable placeholder="Pick a date" data={dayOptions} value={dateB} onChange={v => { setDateB(v); setWarnings([]) }} />
        ) : (
          <Select label="New officer" description={`${current} is taken off ${formatWeekday(day.date)}.`}
            searchable placeholder="Pick an officer" data={personOptions} value={personId} onChange={v => { setPersonId(v); setWarnings([]) }} />
        )}
        <Text size="xs" c="dimmed">The rota stays published. The officers involved get an app notification and an email.</Text>
        {warnings.length > 0 && (
          <Alert color="yellow" icon={<IconAlertTriangle size={18} />} title="Check this first">
            <List size="sm">{warnings.map((w, i) => <List.Item key={i}>{w}</List.Item>)}</List>
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button loading={apply.isPending} disabled={!ready} color={warnings.length ? 'yellow' : undefined}
            onClick={() => apply.mutate(warnings.length > 0)}>
            {warnings.length ? 'Apply anyway' : kind === 'swap' ? 'Swap' : 'Replace'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

function OverrideModal({ day, detail, onClose, onSaved }: {
  day: RotaDay; detail: RunDetail; onClose: () => void; onSaved: () => void
}) {
  // A section per slot of the day, saved together.
  const slots = slotsOf(day, detail)
  const canTake = useCanTake()
  const [picks, setPicks] = useState(() => new Map(slots.map(s => [s.slot, { personId: s.personId, through: null as string | null }])))
  const [warnings, setWarnings] = useState<string[]>([])
  const choose = (slot: RotaDay['slot'], change: { personId?: string | null; through?: string | null }) => {
    setPicks(m => new Map(m).set(slot, { ...m.get(slot)!, ...change }))
    setWarnings([])
  }
  const changed = slots.filter(s => picks.get(s.slot)!.personId !== s.personId || picks.get(s.slot)!.through)
  const lastDay = detail.days.reduce((m, d) => (d.date > m ? d.date : m), day.date)

  const counts = new Map(detail.stats.map(s => [s.personId, s]))
  const options = (slot: RotaDay) => [
    ...detail.stats.map(s => ({
      value: s.personId,
      label: `${s.name} — ${s.total} shift(s), ${s.weekendHoliday} wkend${s.dayCallWeeks ? `, ${s.dayCallWeeks} day-call wk` : ''}`,
    })),
    ...(detail.others ?? []).map(o => ({ value: o.personId, label: `${o.name} — not in this rota` })),
  ].filter(o => canTake(slot, o.value))

  const save = useMutation({
    mutationFn: async () => {
      const done: { warnings: string[]; text: string }[] = []
      for (const s of changed) {   // one after the other, so the second is checked against the first
        const { personId, through } = picks.get(s.slot)!
        const r = await api.admin.override(detail.run.id, s.date, personId, s.slot, through)
        done.push({ warnings: r.warnings, text: `${slots.length > 1 ? `${slotName(s)}, ` : ''}${formatWeekday(s.date)}${through ? ` to ${formatWeekday(through)}` : ''}: ${r.day.personName ?? 'unassigned'}.` })
      }
      return done
    },
    onSuccess: done => {
      const all = done.flatMap(d => d.warnings)
      if (all.length) setWarnings(all)
      else { onClose(); notifyOk(done.map(d => d.text).join(' ')) }
    },
    onError: e => notifyError(e),
    onSettled: onSaved,   // also after an error: the first section may have been saved
  })

  return (
    <Modal opened onClose={onClose} title={`${formatWeekday(day.date)}${day.holidayName ? `, ${day.holidayName}` : ''}`}>
      <Stack>
        {slots.map((s, i) => (
          <Stack key={s.slot} gap="xs" pt={i ? 'md' : 0} style={i ? { borderTop: '1px solid var(--line)' } : undefined}>
            <Select label={slotName(s)} searchable clearable placeholder="Unassigned"
              description={`Currently: ${s.personId ? counts.get(s.personId)?.name ?? s.personName : 'Unassigned'}${s.isManual ? ' (changed manually)' : ''}`}
              data={options(s)} value={picks.get(s.slot)!.personId} onChange={v => choose(s.slot, { personId: v })} />
            {s.slot !== 'OnCall' && (
              <DatePickerInput label="Until (optional)" description={s.slot.startsWith('DayCall') ? 'Give them every working day up to this date, e.g. Friday for the week.' : 'Give the same specialist every day up to this date: their block.'}
                value={picks.get(s.slot)!.through} onChange={d => choose(s.slot, { through: (d as string | null) ?? null })}
                minDate={s.date} maxDate={lastDay} valueFormat="ddd D MMM YYYY" clearable />
            )}
          </Stack>
        ))}
        {warnings.length > 0 && (
          <Alert color="yellow" icon={<IconAlertTriangle size={18} />} title="Saved, but check this">
            <List size="sm">{warnings.map((w, i) => <List.Item key={i}>{w}</List.Item>)}</List>
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>{warnings.length ? 'Close' : 'Cancel'}</Button>
          {!warnings.length && (
            <Button onClick={() => save.mutate()} loading={save.isPending} disabled={changed.length === 0}>Save</Button>
          )}
        </Group>
      </Stack>
    </Modal>
  )
}

/** Show the draft to officers so they can check their dates and swap, before publishing. */
function ReviewModal({ runId, period, onClose, onDone }: { runId: string; period: Period; onClose: () => void; onDone: () => void }) {
  const [deadline, setDeadline] = useState<string | null>(null)
  const send = useMutation({
    mutationFn: () => api.admin.sendForReview(runId, deadline),
    onSuccess: () => { onDone(); onClose(); notifyOk('Sent for review: officers are notified and can request swaps.') },
  })
  return (
    <Modal opened onClose={onClose} title={`Send ${period.name} for review`}>
      <Stack>
        <Text size="sm">
          Officers see this draft on My on-call and can ask each other to swap dates; an accepted swap updates the rota
          immediately. You can still change days yourself. Nothing counts until you publish.
        </Text>
        <DatePickerInput label="Swap deadline (optional)" description="Last day officers can request or accept swaps. Empty = until you publish."
          value={deadline} onChange={d => setDeadline((d as string | null) ?? null)} valueFormat="D MMM YYYY" clearable />
        {send.error && <Text c="red" size="sm">{send.error.message}</Text>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button loading={send.isPending} onClick={() => send.mutate()}>Send for review</Button>
        </Group>
      </Stack>
    </Modal>
  )
}
