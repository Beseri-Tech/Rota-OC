import {
  ActionIcon, Anchor, Badge, Button, Checkbox, Chip, Group, Input, List, Menu, Modal, NumberInput, Paper, Radio, SegmentedControl, Select, SimpleGrid, Stack,
  Switch, Table, Text, TextInput, Tooltip,
} from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { modals } from '@mantine/modals'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IconBuildingHospital, IconCalendarOff, IconChevronDown, IconDoorExit, IconDots, IconEdit, IconFileImport, IconFilterOff, IconMailForward, IconMapPin, IconPlayerPause, IconSearch, IconTrash, IconUserCheck, IconUserPlus,
} from '@tabler/icons-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { api, DUTIES, type AccountRole, type AdminPerson, type Clinic, type Department, type Duty, type InviteResult, type OfficerStatus, type UpsertPerson } from '../../api'
import { useMe } from '../../auth'
import { ErrorBox, Loading } from '../../components/common'
import { formatLong, todayIso } from '../../dates'
import { ACCESS_LABEL, DUTY_LABEL, notifyError, notifyOk, positionText } from '../../lib'
import { ImportModal } from './ImportModal'
import { ClinicEventsModal } from './ClinicEventsModal'
import { type IssuedLogin, TempPasswordsModal } from './TempPasswords'

const blank: UpsertPerson = {
  name: '', code: null, status: 'OnCall', extraShift: false, preferWeekendHoliday: false, weekendWeight: 1,
  statusReason: null, excludedUntil: null, clinicId: null, phone: null, email: '', role: 'Officer', enabled: true,
  blockedWeekdays: [], blockedReason: null, duty: 'Primary', department: null, managesDuties: [], onRota: true,
}

/** Second callers and specialists are OMFS or PAEDS. */
const hasDepartment = (d: Duty) => d === 'Second' || d === 'Specialist'
/** People on a rota other than the first caller's may be added without a sign-in (e.g. DSAs during the trial). */
const loginOptional = (v: { onRota: boolean; duty: Duty; role: AccountRole }) => v.onRota && v.duty !== 'Primary' && v.role === 'Officer'
/** As the API: an admin only changes people whose access is no wider than their own; supervisors and masters change anyone. */
const canManage = (mine: Duty[] | null | undefined, p: AdminPerson) => mine == null || (p.role !== 'Supervisor' &&
  (p.role === 'Officer' ? [p.duty] : [...(p.onRota ? [p.duty] : []), ...(p.managesDuties ?? [])]).every(d => mine.includes(d)))

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const STATUS_LABEL: Record<OfficerStatus, string> = { OnCall: 'On call', Excluded: 'Excluded', Left: 'Left' }
const STATUS_COLOR: Record<OfficerStatus, string> = { OnCall: 'green', Excluded: 'yellow', Left: 'gray' }

type StatusFilter = OfficerStatus | 'OffRota' | 'All'
/** Everyone is in one tab: someone not on any rota isn't "On call" (unless they have left or are excluded). */
const tabOf = (p: AdminPerson): Exclude<StatusFilter, 'All'> => (p.status === 'OnCall' && !p.onRota ? 'OffRota' : p.status)

/** Sign-in state, for the sign-in filter. */
type AccountFilter = 'email' | 'pending' | 'active' | 'disabled'
const ACCOUNT_FILTERS: { value: AccountFilter; label: string }[] = [
  { value: 'email', label: 'Email needed' },
  { value: 'pending', label: 'Invited, not signed in' },
  { value: 'active', label: 'Signed in' },
  { value: 'disabled', label: 'Sign-in disabled' },
]
const accountMatches = (p: AdminPerson, f: AccountFilter) =>
  f === 'email' ? !p.email
  : f === 'pending' ? p.accountEnabled && p.invitePending
  : f === 'active' ? p.accountEnabled && !p.invitePending
  : !!p.email && !p.enabled

/** What someone can manage (masters are added on All hospitals). Separate from their position. */
const ACCESS: { value: AccountRole; help: string }[] = [
  { value: 'Officer', help: 'Their own leave, swaps and cases.' },
  { value: 'Admin', help: 'Also manages the rotas you choose.' },
  { value: 'Supervisor', help: 'Manages every rota and person here, and gives others access.' },
]

type FlagFilter = 'weekends' | 'extra' | 'weight'
const FLAG_FILTERS: { value: FlagFilter; label: string }[] = [
  { value: 'weekends', label: 'Prefers weekends' },
  { value: 'extra', label: 'Takes extra shifts' },
  { value: 'weight', label: 'Weekend weight above 1' },
]
const flagMatches = (p: AdminPerson, f: FlagFilter) =>
  f === 'weekends' ? p.preferWeekendHoliday : f === 'extra' ? p.extraShift : p.weekendWeight > 1

/** Clinic filter value for people without a clinic. */
const NO_CLINIC = 'none'
/** Position filter value for people who aren't on call. */
const OFF_ROTA = 'none'

// Sort key that puts people without a state/district/clinic last.
const last = (s: string | null) => s ?? '￿'

export function PeopleTab() {
  const qc = useQueryClient()
  const people = useQuery({ queryKey: ['admin', 'people'], queryFn: api.admin.people })
  const clinics = useQuery({ queryKey: ['admin', 'clinics'], queryFn: api.admin.clinics })
  const states = useQuery({ queryKey: ['admin', 'states'], queryFn: api.admin.states })
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('OnCall')
  const [stateId, setStateId] = useState<string | null>(null)
  const [districtId, setDistrictId] = useState<string | null>(null)
  const [clinicId, setClinicId] = useState<string | null>(null)
  const [account, setAccount] = useState<AccountFilter | null>(null)
  const [role, setRole] = useState<string | null>(null)
  const [flag, setFlag] = useState<FlagFilter | null>(null)
  const [duty, setDuty] = useState<string | null>(null)
  const filtered = !!(search.trim() || stateId || districtId || clinicId || account || role || flag || duty)
  const clearFilters = () => {
    setSearch(''); setStateId(null); setDistrictId(null); setClinicId(null); setAccount(null); setRole(null); setFlag(null); setDuty(null)
  }
  const [editing, setEditing] = useState<{ person: AdminPerson | null; value: UpsertPerson } | null>(null)
  const [changing, setChanging] = useState<{ person: AdminPerson; to: 'Excluded' | 'Left' } | null>(null)
  const [transferring, setTransferring] = useState<AdminPerson | null>(null)
  const me = useMe().data
  const meId = me?.accountId
  const [importOpen, setImportOpen] = useState(false)
  const [eventsOpen, setEventsOpen] = useState(false)
  const [issued, setIssued] = useState<IssuedLogin[]>([])

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'people'] })
    qc.invalidateQueries({ queryKey: ['admin', 'clinics'] })
    qc.invalidateQueries({ queryKey: ['admin', 'states'] })
    qc.invalidateQueries({ queryKey: ['people'] })
  }

  const onInvited = (name: string, email: string, invite: InviteResult) => {
    if (invite.tempPassword) setIssued([{ name, email, tempPassword: invite.tempPassword }])
    else notifyOk(`Invite emailed to ${email}.`)
  }

  const remove = useMutation({
    mutationFn: (id: string) => api.admin.deletePerson(id),
    onSuccess: () => { refresh(); notifyOk('Person removed.') },
    onError: e => notifyError(e, 'Could not remove'),
  })

  const resend = useMutation({
    mutationFn: (p: AdminPerson) => api.admin.resendPersonInvite(p.id),
    onSuccess: (r, p) => { refresh(); onInvited(p.name, p.email!, r) },
    onError: e => notifyError(e),
  })

  const backOnCall = useMutation({
    mutationFn: (p: AdminPerson) => api.admin.updatePerson(p.id, { ...toUpsert(p), status: 'OnCall' }),
    onSuccess: (_, p) => { refresh(); notifyOk(`${p.name} is back on call.`) },
    onError: e => notifyError(e),
  })

  // Cascading choices: districts of the chosen state, clinics of the chosen district (or state).
  const districtOptions = useMemo(() => (states.data ?? []).filter(s => !stateId || s.id === stateId)
    .map(s => ({ group: s.name, items: s.districts.map(d => ({ value: d.id, label: d.name })) })), [states.data, stateId])
  const clinicChoices = useMemo(() => {
    const stateOf = new Map((states.data ?? []).flatMap(s => s.districts.map(d => [d.id, s.id] as const)))
    const list = (clinics.data ?? []).filter(c => (!districtId || c.districtId === districtId)
      && (!stateId || stateOf.get(c.districtId) === stateId))
    return [{ value: NO_CLINIC, label: 'No clinic' }, ...list.map(c => ({ value: c.id, label: c.name }))]
  }, [clinics.data, states.data, stateId, districtId])

  const counts = useMemo(() => {
    const c = { OnCall: 0, OffRota: 0, Excluded: 0, Left: 0 }
    for (const p of people.data ?? []) c[tabOf(p)]++
    return c
  }, [people.data])

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (people.data ?? [])
      .filter(p => (status === 'All' || tabOf(p) === status)
        && (!stateId || p.stateId === stateId)
        && (!districtId || p.districtId === districtId)
        && (!clinicId || (clinicId === NO_CLINIC ? !p.clinicId : p.clinicId === clinicId))
        && (!account || accountMatches(p, account))
        && (!role || p.role === role)
        && (!flag || flagMatches(p, flag))
        && (!duty || (p.onRota && p.duty === duty))
        && (!s || p.name.toLowerCase().includes(s) || p.code.toLowerCase().includes(s) || p.email?.includes(s)
          || p.phone?.replace(/\D/g, '').includes(s.replace(/\D/g, '') || '-')))
      // Like the sheet: grouped by state, district, then clinic.
      .sort((a, b) => last(a.state).localeCompare(last(b.state))
        || last(a.district).localeCompare(last(b.district))
        || last(a.clinicName).localeCompare(last(b.clinicName))
        || a.sortOrder - b.sortOrder)
  }, [people.data, search, status, stateId, districtId, clinicId, account, role, flag, duty])

  const needEmail = (people.data ?? []).filter(p => !p.email && p.status !== 'Left' && !loginOptional(p)).length

  if (people.isLoading || clinics.isLoading || states.isLoading) return <Loading />
  if (people.error || clinics.error || states.error) return <ErrorBox error={people.error ?? clinics.error ?? states.error} />


  const today = todayIso()

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <SegmentedControl value={status} onChange={v => setStatus(v as StatusFilter)} data={[
          { value: 'OnCall', label: `On call (${counts.OnCall})` },
          { value: 'OffRota', label: `Not on call (${counts.OffRota})` },
          { value: 'Excluded', label: `Excluded (${counts.Excluded})` },
          { value: 'Left', label: `Left (${counts.Left})` },
          { value: 'All', label: 'All' },
        ]} />
        <Group gap="xs">
          <Menu position="bottom-end" withinPortal>
            <Menu.Target><Button variant="default" rightSection={<IconChevronDown size={14} />}>Clinics</Button></Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconMapPin size={16} />} component={Link} to="/admin/locations">Clinics and districts</Menu.Item>
              <Menu.Item leftSection={<IconCalendarOff size={16} />} onClick={() => setEventsOpen(true)}>Clinic event days</Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <Button variant="default" leftSection={<IconFileImport size={16} />} onClick={() => setImportOpen(true)}>Import CSV</Button>
          <Button leftSection={<IconUserPlus size={16} />} onClick={() => setEditing({ person: null, value: { ...blank, duty: me?.duties?.[0] ?? 'Primary' } })}>Add person</Button>
        </Group>
      </Group>

      {needEmail > 0 && (
        <Paper className="panel" p="sm" bg="var(--warn-bg)" style={{ borderColor: 'var(--warn-border)' }}>
          <Group justify="space-between" wrap="wrap">
            <Text size="sm">
              <b>{needEmail} {needEmail === 1 ? 'person has' : 'people have'} no email yet</b>, so they can’t sign in.
              They stay on the rota; edit each one to add their email and invite them.
            </Text>
            <Button size="compact-sm" variant="default" onClick={() => { setAccount('email'); setStatus('All') }}>Show them</Button>
          </Group>
        </Paper>
      )}

      <Paper className="panel" p="md">
        <SimpleGrid cols={{ base: 2, lg: 4 }} spacing="sm" verticalSpacing="sm">
          <TextInput aria-label="Search" placeholder="Name, code, email or phone" leftSection={<IconSearch size={16} />} value={search}
            onChange={e => setSearch(e.currentTarget.value)} />
          <Select aria-label="Position" placeholder="Any position" clearable value={duty} onChange={setDuty}
            data={DUTIES.map(d => ({ value: d, label: DUTY_LABEL[d] }))} />
          <Select aria-label="Access" placeholder="Any access" clearable value={role} onChange={setRole}
            data={ACCESS.map(r => ({ value: r.value, label: ACCESS_LABEL[r.value] }))} />
          <Select aria-label="Sign-in" placeholder="Any sign-in" clearable value={account} data={ACCOUNT_FILTERS}
            onChange={v => setAccount(v as AccountFilter | null)} />
          <Select aria-label="State" placeholder="All states" clearable value={stateId}
            data={(states.data ?? []).map(st => ({ value: st.id, label: st.name }))}
            onChange={v => { setStateId(v); setDistrictId(null); setClinicId(null) }} />
          <Select aria-label="District" placeholder="All districts" clearable searchable value={districtId} data={districtOptions}
            onChange={v => { setDistrictId(v); setClinicId(null) }} />
          <Select aria-label="Clinic" placeholder="All clinics" clearable searchable value={clinicId} data={clinicChoices} onChange={setClinicId} />
          <Select aria-label="Preference" placeholder="Any preference" clearable value={flag} data={FLAG_FILTERS}
            onChange={v => setFlag(v as FlagFilter | null)} />
        </SimpleGrid>
        <Group justify="space-between" mt="sm" mih={26}>
          <Text size="sm" c="dimmed">{rows.length} of {people.data!.length} shown</Text>
          {filtered && <Button variant="subtle" size="compact-sm" leftSection={<IconFilterOff size={14} />} onClick={clearFilters}>Clear filters</Button>}
        </Group>
      </Paper>

      <Paper className="panel">
        <Table.ScrollContainer minWidth={960}>
          <Table highlightOnHover verticalSpacing={6} style={{ fontVariantNumeric: 'tabular-nums' }}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th fw={500} c="var(--text-2)">Code</Table.Th>
                <Table.Th fw={500} c="var(--text-2)">Name</Table.Th>
                <Table.Th fw={500} c="var(--text-2)">Position</Table.Th>
                <Table.Th fw={500} c="var(--text-2)">Clinic</Table.Th>
                <Table.Th fw={500} c="var(--text-2)">Sign-in</Table.Th>
                <Table.Th fw={500} c="var(--text-2)">Phone</Table.Th>
                <Table.Th fw={500} c="var(--text-2)">Status</Table.Th>
                <Table.Th fw={500} c="var(--text-2)">Flags</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.length === 0 && (
                <Table.Tr><Table.Td colSpan={9}><Text c="dimmed" ta="center" py="md">Nobody matches.</Text></Table.Td></Table.Tr>
              )}
              {rows.map(p => (
                <Table.Tr key={p.id} opacity={p.status === 'Left' ? 0.55 : 1}>
                  <Table.Td><Text size="sm" c="var(--text-2)">{p.code}</Text></Table.Td>
                  <Table.Td>
                    <Text fw={500} size="sm">{p.name}</Text>
                    {p.role !== 'Officer' && (
                      <Tooltip label={p.role === 'Supervisor' ? 'Manages every rota' : `Manages ${DUTIES.filter(d => (p.onRota && d === p.duty) || p.managesDuties?.includes(d)).map(d => DUTY_LABEL[d]).join(', ')}`} withArrow>
                        <Badge size="sm" variant="light">{ACCESS_LABEL[p.role]}</Badge>
                      </Tooltip>
                    )}
                  </Table.Td>
                  <Table.Td>
                    {p.onRota ? <Group gap={8} wrap="nowrap"><span className={`rota-dot ${p.duty.toLowerCase()}`} style={{ flexShrink: 0 }} /><Text size="sm">{positionText(p)}</Text></Group>
                      : <Text size="sm" c="dimmed">Not on call</Text>}
                  </Table.Td>
                  <Table.Td>
                    {p.clinicName
                      ? <>{p.clinicName}<Text size="xs" c="dimmed">{p.district}, {p.state}</Text></>
                      : <Text span c="dimmed">–</Text>}
                  </Table.Td>
                  <Table.Td>
                    {p.email
                      ? <>
                          <Text size="sm">{p.email}</Text>
                          {!p.enabled ? <Badge size="xs" color="gray" variant="light">Disabled</Badge>
                            : !p.invited ? <Badge size="xs" color="gray" variant="light">Not invited</Badge>
                            : p.invitePending && <Badge size="xs" color="yellow" variant="light">Invited</Badge>}
                        </>
                      : loginOptional(p) ? <Text span size="sm" c="dimmed">No sign-in</Text>
                      : <Badge size="sm" color="yellow" variant="light">Email needed</Badge>}
                  </Table.Td>
                  <Table.Td>
                    {p.phone ? <Anchor href={`tel:${p.phone}`} size="sm">{p.phone}</Anchor> : <Text span c="dimmed">–</Text>}
                  </Table.Td>
                  <Table.Td>
                    {!p.onRota ? <Text span c="dimmed">–</Text> : <>
                    <Badge color={STATUS_COLOR[p.status]} variant="light">{STATUS_LABEL[p.status]}</Badge>
                    {p.statusReason && <Text size="xs">{p.statusReason}</Text>}
                    {p.excludedUntil && (
                      <Text size="xs" c={p.excludedUntil <= today ? 'red' : 'dimmed'} fw={p.excludedUntil <= today ? 500 : undefined}>
                        {p.excludedUntil <= today ? 'Due back ' : 'Until '}{formatLong(p.excludedUntil)}
                      </Text>
                    )}
                    </>}
                  </Table.Td>
                  <Table.Td>
                    <Group gap={4}>
                      {p.preferWeekendHoliday && <Badge variant="light" styles={{ root: { background: 'var(--pref-bg)', color: 'var(--pref-text)' } }}>Prefers weekends</Badge>}
                      {p.extraShift && <Badge color="gray" variant="light">Extra</Badge>}
                      {p.weekendWeight > 1 && <Badge color="gray" variant="light">Weight {p.weekendWeight}</Badge>}
                      {p.blockedWeekdays.length > 0 && (
                        <Tooltip label={p.blockedReason ?? 'Never on call on these days'} withArrow>
                          <Badge color="gray" variant="light">No {p.blockedWeekdays.map(d => WEEKDAYS[d].slice(0, 3)).join(', ')}</Badge>
                        </Tooltip>
                      )}
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Group gap={4} justify="flex-end" wrap="nowrap">
                      {canManage(me?.duties, p) ? <>
                        <ActionIcon variant="subtle" aria-label={`Edit ${p.name}`} onClick={() => setEditing({ person: p, value: toUpsert(p) })}>
                          <IconEdit size={18} />
                        </ActionIcon>
                        <Menu position="bottom-end" withinPortal>
                          <Menu.Target>
                            <ActionIcon variant="subtle" color="gray" aria-label={`More for ${p.name}`}
                              loading={(resend.isPending && resend.variables?.id === p.id) || (backOnCall.isPending && backOnCall.variables?.id === p.id)}>
                              <IconDots size={18} />
                            </ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            {p.email && p.enabled && p.status !== 'Left' && (
                              <Menu.Item leftSection={<IconMailForward size={16} />} onClick={() => modals.openConfirmModal({
                                title: `${p.invited ? 'New temporary password' : 'Invite'} for ${p.name}?`,
                                children: <Text size="sm">{p.invited
                                  ? 'Their current password stops working. They’ll choose a new one when they sign in.'
                                  : `They get a temporary password at ${p.email}.`}</Text>,
                                labels: { confirm: 'Send', cancel: 'Cancel' },
                                onConfirm: () => resend.mutate(p),
                              })}>{p.invited ? 'Send a new temporary password' : 'Send the invite'}</Menu.Item>
                            )}
                            {p.onRota && p.status !== 'OnCall' && (
                              <Menu.Item leftSection={<IconUserCheck size={16} />} onClick={() => backOnCall.mutate(p)}>Put back on call</Menu.Item>
                            )}
                            {p.onRota && p.status === 'OnCall' && <>
                              <Menu.Item leftSection={<IconPlayerPause size={16} />} onClick={() => setChanging({ person: p, to: 'Excluded' })}>Exclude for a while</Menu.Item>
                              {p.id !== meId && <Menu.Item leftSection={<IconDoorExit size={16} />} onClick={() => setChanging({ person: p, to: 'Left' })}>Mark as left</Menu.Item>}
                            </>}
                            {p.onRota && (p.status !== 'Left' || p.email) && p.id !== meId && (
                              <Menu.Item leftSection={<IconBuildingHospital size={16} />} onClick={() => setTransferring(p)}>Transfer to another hospital</Menu.Item>
                            )}
                            {p.id !== meId && <>
                              <Menu.Divider />
                              <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => modals.openConfirmModal({
                                title: `Delete ${p.name}?`,
                                children: <Text size="sm">Only for mistakes – this also removes their sign-in and leave. If they moved out, use "Mark as left" so their history is kept.</Text>,
                                labels: { confirm: 'Delete', cancel: 'Cancel' },
                                confirmProps: { color: 'red' },
                                onConfirm: () => remove.mutate(p.id),
                              })}>Delete</Menu.Item>
                            </>}
                          </Menu.Dropdown>
                        </Menu>
                      </> : (
                        <Tooltip label="They have more access than you. Ask a supervisor to change them." withArrow>
                          <Text size="xs" c="dimmed">View only</Text>
                        </Tooltip>
                      )}
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Paper>

      {editing && (
        <PersonModal editing={editing} clinics={clinics.data!} onClose={() => setEditing(null)} onSaved={refresh}
          onInvited={onInvited} />
      )}
      {changing && <StatusModal {...changing} onClose={() => setChanging(null)} onSaved={refresh} />}
      {transferring && <TransferModal person={transferring} onClose={() => setTransferring(null)} onSaved={refresh} />}
      {importOpen && (
        <ImportModal clinics={clinics.data!} onClose={() => setImportOpen(false)} onSaved={refresh} onIssued={setIssued} />
      )}
      <ClinicEventsModal opened={eventsOpen} clinics={clinics.data!} onClose={() => setEventsOpen(false)} />
      <TempPasswordsModal logins={issued} onClose={() => setIssued([])} />
    </Stack>
  )
}

const toUpsert = (p: AdminPerson): UpsertPerson => ({
  name: p.name, code: p.code, status: p.status, extraShift: p.extraShift, preferWeekendHoliday: p.preferWeekendHoliday,
  weekendWeight: p.weekendWeight, statusReason: p.statusReason, excludedUntil: p.excludedUntil,
  clinicId: p.clinicId, phone: p.phone, email: p.email ?? '', role: p.role, enabled: p.enabled,
  blockedWeekdays: p.blockedWeekdays, blockedReason: p.blockedReason,
  duty: p.duty, department: p.department, managesDuties: p.managesDuties ?? [], onRota: p.onRota,
})

/** Clinics grouped under "District, State". */
const clinicOptions = (clinics: Clinic[]) =>
  [...new Set(clinics.map(c => `${c.district}, ${c.state}`))].map(group => ({
    group, items: clinics.filter(c => `${c.district}, ${c.state}` === group).map(c => ({ value: c.id, label: c.name })),
  }))

/** Reason + (for Excluded) expected return date; shared by the edit form and the quick status modal. */
function StatusFields({ status, reason, until, onReason, onUntil }: {
  status: OfficerStatus; reason: string | null; until: string | null
  onReason: (v: string | null) => void; onUntil: (v: string | null) => void
}) {
  if (status === 'OnCall') return null
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }}>
      <TextInput label="Reason" required data-autofocus value={reason ?? ''} onChange={e => onReason(e.currentTarget.value || null)}
        placeholder={status === 'Excluded' ? 'e.g. CUTI BERSALIN, PREGNANT' : 'e.g. PINDAH, RESIGN'} maxLength={200} />
      {status === 'Excluded' && (
        <DatePickerInput label="Expected back" description="Optional – a reminder only, not applied automatically"
          value={until} onChange={d => onUntil((d as string | null) ?? null)} valueFormat="D MMM YYYY" clearable />
      )}
    </SimpleGrid>
  )
}

/** Moves someone to another hospital: their sign-in, phone and ETAP profile go with them; this record stays as Left. */
function TransferModal({ person, onClose, onSaved }: { person: AdminPerson; onClose: () => void; onSaved: () => void }) {
  const targets = useQuery({ queryKey: ['admin', 'transfer-targets'], queryFn: api.admin.transferTargets })
  const [facilityId, setFacilityId] = useState<string | null>(null)
  const options = useMemo(() => [...new Set((targets.data ?? []).map(t => t.state))].map(group => ({
    group, items: targets.data!.filter(t => t.state === group).map(t => ({ value: t.id, label: `${t.name} (${t.code}), ${t.district}` })),
  })), [targets.data])
  const save = useMutation({
    mutationFn: () => api.admin.transferPerson(person.id, facilityId!),
    onSuccess: r => { onSaved(); onClose(); notifyOk(`${person.name} moved to ${r.hospital}.`) },
  })

  return (
    <Modal opened onClose={onClose} title={`Transfer ${person.name}`} size="lg">
      <form onSubmit={e => { e.preventDefault(); save.mutate() }}>
        <Stack>
          <Select label="New hospital" placeholder={targets.isLoading ? 'Loading…' : 'Choose the hospital'} data={options}
            value={facilityId} onChange={setFacilityId} searchable nothingFoundMessage="No other hospital uses Rota-OC yet" />
          <Text size="sm" c="dimmed">What happens:</Text>
          <List size="sm" spacing={4}>
            <List.Item><b>Here:</b> they're marked as left (PINDAH) and can't sign in to this hospital. Their past shifts, leave, cases and claims stay here.</List.Item>
            <List.Item><b>There:</b> they're added as staff in the same position, with the same sign-in, phone number and ETAP profile. Their tally starts at zero, and that hospital can set it, their clinic and their access.</List.Item>
            <List.Item>They'll need to sign in again on the website and the app.</List.Item>
          </List>
          <Text size="sm">Check any upcoming shifts first: a transfer doesn't change rotas that are already out.</Text>
          {save.error && <Text c="red" size="sm">{save.error.message}</Text>}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending} disabled={!facilityId}>Transfer</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

function StatusModal({ person, to, onClose, onSaved }: {
  person: AdminPerson; to: 'Excluded' | 'Left'; onClose: () => void; onSaved: () => void
}) {
  const [reason, setReason] = useState<string | null>(null)
  const [until, setUntil] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: () => api.admin.updatePerson(person.id, { ...toUpsert(person), status: to, statusReason: reason, excludedUntil: until }),
    onSuccess: () => { onSaved(); onClose(); notifyOk(`${person.name} ${to === 'Left' ? 'marked as left' : 'excluded from the rota'}.`) },
  })

  return (
    <Modal opened onClose={onClose} title={`${to === 'Left' ? 'Mark as left' : 'Exclude'}: ${person.name}`} size="lg">
      <form onSubmit={e => { e.preventDefault(); save.mutate() }}>
        <Stack>
          <Text size="sm" c="dimmed">
            {to === 'Left'
              ? 'They leave the rota and the leave page, and can no longer sign in. Past shifts stay in history and totals. Moving to another hospital that uses Rota-OC? Use "Transfer to another hospital" instead, so they keep their sign-in.'
              : 'They stay in the list but are not put on the rota until you put them back on call.'}
          </Text>
          <StatusFields status={to} reason={reason} until={until} onReason={setReason} onUntil={setUntil} />
          {save.error && <Text c="red" size="sm">{save.error.message}</Text>}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>Cancel</Button>
            <Button type="submit" color={to === 'Left' ? 'red' : undefined} loading={save.isPending} disabled={!reason?.trim()}>
              {to === 'Left' ? 'Mark as left' : 'Exclude'}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

function PersonModal({ editing, clinics, onClose, onSaved, onInvited }: {
  editing: { person: AdminPerson | null; value: UpsertPerson }; clinics: Clinic[]; onClose: () => void; onSaved: () => void
  onInvited: (name: string, email: string, invite: InviteResult) => void
}) {
  const { person } = editing
  const me = useMe().data
  const isSelf = !!person && person.id === me?.accountId
  const [v, setV] = useState(editing.value)
  const set = <K extends keyof UpsertPerson>(k: K, value: UpsertPerson[K]) => setV(s => ({ ...s, [k]: value }))
  const rota = v.onRota
  const noLogin = loginOptional(v) && !v.email.trim()
  const willInvite = !noLogin && !person?.invited && (!rota || v.status !== 'Left')
  // An admin adds and edits people on the rotas they run; supervisors and masters also decide access and who is off call.
  const givesAccess = me?.duties == null
  const extraDuties = DUTIES.filter(d => !rota || d !== v.duty)
  const runsNothing = v.role === 'Admin' && !rota && v.managesDuties.length === 0
  const hasExtras = v.preferWeekendHoliday || v.extraShift || v.weekendWeight > 1 || v.blockedWeekdays.length > 0

  const save = useMutation({
    mutationFn: () => {
      // Rota status (on call / excluded / left) is for people on a rota; anyone else who leaves is switched off with "Can sign in".
      const body = rota ? { ...v, email: v.email.trim() }
        : { ...v, email: v.email.trim(), department: null, status: 'OnCall' as const, statusReason: null, excludedUntil: null }
      return person ? api.admin.updatePerson(person.id, body) : api.admin.createPerson(body)
    },
    onSuccess: r => {
      onSaved()
      onClose()
      if (r.invite) onInvited(v.name, v.email.trim().toLowerCase(), r.invite)
      else notifyOk(`${v.name} saved.`)
    },
  })

  const pickPosition = (x: string | null) => setV(s => x === OFF_ROTA
    // Staff with no position would have nothing to do, so this also makes them a supervisor or admin.
    ? { ...s, onRota: false, department: null, role: s.role === 'Officer' ? 'Supervisor' : s.role }
    : { ...s, onRota: true, duty: x as Duty, department: hasDepartment(x as Duty) ? s.department : null })

  const clinic = <Select label="Clinic" required={!person && v.duty === 'Primary'} searchable clearable
    placeholder={clinics.length ? 'Pick a clinic' : 'Add clinics first (Manage > Clinics)'}
    data={clinicOptions(clinics)} value={v.clinicId} onChange={id => set('clinicId', id)} />

  return (
    <Modal opened onClose={onClose} title={person ? `Edit ${person.name}` : 'Add person'} size={720}>
      <form onSubmit={e => { e.preventDefault(); save.mutate() }}>
        <Stack gap="md">
          <FormSection title="Details">
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <TextInput {...below} label="Name" required value={v.name} onChange={e => set('name', e.currentTarget.value)} data-autofocus />
              <TextInput {...below} label="Code" description="Blank: the next D-number" value={v.code ?? ''}
                onChange={e => set('code', e.currentTarget.value || null)} maxLength={32} />
              <TextInput {...below} label="Email" type="email" required={!loginOptional(v)} value={v.email} onChange={e => set('email', e.currentTarget.value)}
                maxLength={254} description={noLogin ? 'Optional. Without one they can’t sign in, and you enter their leave.'
                  : willInvite ? 'Saving sends them a temporary password.' : 'What they sign in with.'} />
              <TextInput {...below} label="Phone" type="tel" value={v.phone ?? ''} onChange={e => set('phone', e.currentTarget.value || null)} maxLength={32} />
            </SimpleGrid>
            {person && (
              <Switch label="Can sign in" checked={v.enabled} disabled={isSelf} onChange={e => set('enabled', e.currentTarget.checked)}
                description={isSelf ? "You can't disable yourself." : 'Switching it off signs them out straight away.'} />
            )}
          </FormSection>

          <FormSection title="Position" help="What they do on call.">
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <Select label="On call as" allowDeselect={false} value={rota ? v.duty : OFF_ROTA} onChange={pickPosition}
                data={[...(me?.duties ?? DUTIES).map(d => ({ value: d as string, label: DUTY_LABEL[d] })),
                  ...(givesAccess || !rota ? [{ value: OFF_ROTA, label: 'Not on call' }] : [])]} />
              {rota && hasDepartment(v.duty) && (
                <Input.Wrapper label="Department" required>
                  <SegmentedControl fullWidth value={v.department ?? ''} onChange={x => set('department', x as Department)}
                    data={[{ value: 'Omfs', label: 'OMFS' }, { value: 'Paeds', label: 'PAEDS' }]} />
                </Input.Wrapper>
              )}
              {rota && clinic}
            </SimpleGrid>
            {rota && person && (
              <>
                <Input.Wrapper label="Status">
                  <SegmentedControl fullWidth value={v.status} onChange={x => set('status', x as OfficerStatus)} data={[
                    { value: 'OnCall', label: 'On call' },
                    { value: 'Excluded', label: 'Excluded for now' },
                    ...(isSelf ? [] : [{ value: 'Left', label: 'Left' }]),
                  ]} />
                </Input.Wrapper>
                <StatusFields status={v.status} reason={v.statusReason} until={v.excludedUntil}
                  onReason={x => set('statusReason', x)} onUntil={x => set('excludedUntil', x)} />
              </>
            )}
          </FormSection>

          <FormSection title="Access" help={isSelf ? "What you can manage. You can't change your own access."
            : givesAccess ? 'What they can manage. Any position can have any access.' : 'What they can manage. Only a supervisor can change this.'}>
            <Radio.Group value={v.role} onChange={x => set('role', x as AccountRole)} aria-label="Access">
              <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
                {ACCESS.map(a => (
                  <Radio.Card key={a.value} value={a.value} p="sm" radius="md" className="access-card"
                    disabled={isSelf || !givesAccess || (a.value === 'Officer' && !rota)}>
                    <Group gap="xs" wrap="nowrap" align="flex-start">
                      <Radio.Indicator mt={2} />
                      <div>
                        <Text size="sm" fw={600}>{ACCESS_LABEL[a.value]}</Text>
                        <Text size="xs" c="dimmed">{a.value === 'Officer' && !rota ? 'Needs a position.' : a.help}</Text>
                      </div>
                    </Group>
                  </Radio.Card>
                ))}
              </SimpleGrid>
            </Radio.Group>
            {v.role === 'Admin' && givesAccess && (
              <Input.Wrapper label={rota ? `Manages ${DUTY_LABEL[v.duty]}, and also` : 'Manages'} required={!rota}
                error={runsNothing ? 'Choose at least one rota.' : undefined}>
                <Chip.Group multiple value={v.managesDuties} onChange={x => set('managesDuties', x as Duty[])}>
                  <Group gap={6} mt={4}>{extraDuties.map(d => <Chip key={d} value={d} size="sm">{DUTY_LABEL[d]}</Chip>)}</Group>
                </Chip.Group>
              </Input.Wrapper>
            )}
          </FormSection>

          {rota && (
            <details className="form-section" open={hasExtras && !!person ? true : undefined}>
              <summary className="form-summary">Rota preferences <Text span size="sm" c="dimmed">(optional)</Text></summary>
              <Stack gap="md" mt="sm">
                <SimpleGrid cols={{ base: 1, sm: 2 }}>
                  <Stack gap="xs" justify="center">
                    <Checkbox label="Prefers weekends and public holidays" checked={v.preferWeekendHoliday}
                      onChange={e => set('preferWeekendHoliday', e.currentTarget.checked)} />
                    <Checkbox label="Takes extra shifts" checked={v.extraShift} onChange={e => set('extraShift', e.currentTarget.checked)} />
                  </Stack>
                  <NumberInput {...below} label="Weekend weight" description="1 to 5. Higher gets more weekend and holiday shifts." min={1} max={5}
                    value={v.weekendWeight} onChange={x => set('weekendWeight', Number(x) || 1)} />
                </SimpleGrid>
                <Input.Wrapper {...below} label="Never on call on" description="For example someone working in a state where Sunday is a working day. Uses no leave points.">
                  <Chip.Group multiple value={v.blockedWeekdays.map(String)}
                    onChange={x => set('blockedWeekdays', x.map(Number).sort((a, b) => a - b))}>
                    <Group gap={6} my={6}>
                      {[1, 2, 3, 4, 5, 6, 0].map(d => <Chip key={d} value={String(d)} size="sm">{WEEKDAYS[d].slice(0, 3)}</Chip>)}
                    </Group>
                  </Chip.Group>
                </Input.Wrapper>
                {v.blockedWeekdays.length > 0 && (
                  <TextInput label="Reason" placeholder="e.g. Works in Kedah" maxLength={200} value={v.blockedReason ?? ''}
                    onChange={e => set('blockedReason', e.currentTarget.value || null)} />
                )}
              </Stack>
            </details>
          )}

          <div className="form-actions">
            {save.error && <Text c="red" size="sm" mb="xs" role="alert">{save.error.message}</Text>}
            <Group justify="flex-end">
              <Button variant="default" onClick={onClose}>Cancel</Button>
              <Button type="submit" loading={save.isPending}
                disabled={!v.name.trim() || (!v.email.trim() && !loginOptional(v)) || (!person && rota && v.duty === 'Primary' && !v.clinicId)
                  || (rota && hasDepartment(v.duty) && !v.department) || runsNothing
                  || (rota && v.status !== 'OnCall' && !v.statusReason?.trim())}>
                {willInvite ? (person ? 'Save and invite' : 'Add and invite') : person ? 'Save' : 'Add person'}
              </Button>
            </Group>
          </div>
        </Stack>
      </form>
    </Modal>
  )
}

/** Help text under the field, so fields side by side stay level whether or not they have any. */
const below = { inputWrapperOrder: ['label', 'input', 'description', 'error'] as ('label' | 'input' | 'description' | 'error')[] }

function FormSection({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  return (
    <section className="form-section">
      <Text fw={600}>{title}</Text>
      {help && <Text size="sm" c="dimmed">{help}</Text>}
      <Stack gap="md" mt="sm">{children}</Stack>
    </section>
  )
}
