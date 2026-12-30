import {
  ActionIcon, Anchor, Badge, Button, Checkbox, Chip, Group, List, Modal, NumberInput, Paper, SegmentedControl, Select, SimpleGrid, Stack,
  Switch, Table, Text, TextInput, Tooltip,
} from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { modals } from '@mantine/modals'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IconBuildingHospital, IconCalendarOff, IconDoorExit, IconEdit, IconFileImport, IconFilterOff, IconMailForward, IconMapPin, IconPlayerPause, IconSearch, IconTrash, IconUserCheck, IconUserPlus,
} from '@tabler/icons-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { api, DUTIES, type AccountRole, type AdminPerson, type Clinic, type Department, type Duty, type InviteResult, type OfficerStatus, type UpsertPerson } from '../../api'
import { useMe } from '../../auth'
import { ErrorBox, Loading } from '../../components/common'
import { formatLong, todayIso } from '../../dates'
import { DEPARTMENT_LABEL, DUTY_LABEL, notifyError, notifyOk } from '../../lib'
import { ImportModal } from './ImportModal'
import { ClinicEventsModal } from './ClinicEventsModal'
import { type IssuedLogin, TempPasswordsModal } from './TempPasswords'

const blank: UpsertPerson = {
  name: '', code: null, status: 'OnCall', extraShift: false, preferWeekendHoliday: false, weekendWeight: 1,
  statusReason: null, excludedUntil: null, clinicId: null, phone: null, email: '', role: 'Officer', enabled: true,
  blockedWeekdays: [], blockedReason: null, duty: 'Primary', department: null, managesDuties: [],
}

/** Second callers and specialists are OMFS or PAEDS. */
const hasDepartment = (d: Duty) => d === 'Second' || d === 'Specialist'
/** People on a rota other than the first caller's may be added without a sign-in (e.g. DSAs during the trial). */
const loginOptional = (v: { duty: Duty; role: AccountRole }) => v.duty !== 'Primary' && v.role === 'Officer'
const dutyText = (p: { duty: Duty; department: Department | null }) =>
  DUTY_LABEL[p.duty] + (p.department ? ` ${DEPARTMENT_LABEL[p.department]}` : '')

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const STATUS_LABEL: Record<OfficerStatus, string> = { OnCall: 'On call', Excluded: 'Excluded', Left: 'Left' }
const STATUS_COLOR: Record<OfficerStatus, string> = { OnCall: 'green', Excluded: 'yellow', Left: 'gray' }

type StatusFilter = OfficerStatus | 'All'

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

/** Roles a hospital's people can have (masters are added on All hospitals). */
const ROLES: { value: AccountRole; label: string; help: string }[] = [
  { value: 'Officer', label: 'Officer', help: 'On the rota. Enters their own leave, sees the overview and rota.' },
  { value: 'Admin', label: 'Admin (on call)', help: 'On the rota, and also runs the admin pages.' },
  { value: 'Supervisor', label: 'Supervisor', help: 'Runs the admin pages; never on the rota.' },
]
const onRota = (r: AccountRole) => r === 'Officer' || r === 'Admin'

type FlagFilter = 'weekends' | 'extra' | 'weight'
const FLAG_FILTERS: { value: FlagFilter; label: string }[] = [
  { value: 'weekends', label: 'Prefers weekends' },
  { value: 'extra', label: 'Takes extra shifts' },
  { value: 'weight', label: 'Weekend weight above 1' },
]
const flagMatches = (p: AdminPerson, f: FlagFilter) =>
  f === 'weekends' ? p.preferWeekendHoliday : f === 'extra' ? p.extraShift : p.weekendWeight > 1

/** Clinic filter value for officers without a clinic. */
const NO_CLINIC = 'none'

// Sort key that puts officers without a state/district/clinic last.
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
  const meId = useMe().data?.accountId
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
    onSuccess: () => { refresh(); notifyOk('Officer removed.') },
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
    const c: Record<OfficerStatus, number> = { OnCall: 0, Excluded: 0, Left: 0 }
    for (const p of people.data ?? []) c[p.status]++
    return c
  }, [people.data])

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase()
    return (people.data ?? [])
      .filter(p => (status === 'All' || p.status === status)
        && (!stateId || p.stateId === stateId)
        && (!districtId || p.districtId === districtId)
        && (!clinicId || (clinicId === NO_CLINIC ? !p.clinicId : p.clinicId === clinicId))
        && (!account || accountMatches(p, account))
        && (!role || p.role === role)
        && (!flag || flagMatches(p, flag))
        && (!duty || (onRota(p.role) && p.duty === duty))
        && (!s || p.name.toLowerCase().includes(s) || p.code.toLowerCase().includes(s) || p.email?.includes(s)
          || p.phone?.replace(/\D/g, '').includes(s.replace(/\D/g, '') || '-')))
      // Like the sheet: grouped by state, district, then clinic.
      .sort((a, b) => last(a.state).localeCompare(last(b.state))
        || last(a.district).localeCompare(last(b.district))
        || last(a.clinicName).localeCompare(last(b.clinicName))
        || a.sortOrder - b.sortOrder)
  }, [people.data, search, status, stateId, districtId, clinicId, account, role, flag, duty])

  const needEmail = (people.data ?? []).filter(p => !p.email && p.status !== 'Left' && !loginOptional(p)).length
  const dutiesHere = new Set((people.data ?? []).filter(p => onRota(p.role)).map(p => p.duty))

  if (people.isLoading || clinics.isLoading || states.isLoading) return <Loading />
  if (people.error || clinics.error || states.error) return <ErrorBox error={people.error ?? clinics.error ?? states.error} />


  const today = todayIso()

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <SegmentedControl value={status} onChange={v => setStatus(v as StatusFilter)} data={[
          { value: 'OnCall', label: `On call (${counts.OnCall})` },
          { value: 'Excluded', label: `Excluded (${counts.Excluded})` },
          { value: 'Left', label: `Left (${counts.Left})` },
          { value: 'All', label: 'All' },
        ]} />
        <Group>
          <Button variant="default" leftSection={<IconMapPin size={16} />} component={Link} to="/admin/locations">Clinics &amp; districts</Button>
          <Button variant="default" leftSection={<IconCalendarOff size={16} />} onClick={() => setEventsOpen(true)}>Clinic event days</Button>
          <Button variant="default" leftSection={<IconFileImport size={16} />} onClick={() => setImportOpen(true)}>Import CSV</Button>
          <Button leftSection={<IconUserPlus size={16} />} onClick={() => setEditing({ person: null, value: blank })}>Add person</Button>
        </Group>
      </Group>

      {needEmail > 0 && (
        <Paper className="panel" p="sm" bg="var(--warn-bg)" style={{ borderColor: 'var(--warn-border)' }}>
          <Group justify="space-between" wrap="wrap">
            <Text size="sm">
              <b>{needEmail} {needEmail === 1 ? 'officer has' : 'officers have'} no email yet</b>, so they can’t sign in.
              They stay on the rota; edit each one to add their email and invite them.
            </Text>
            <Button size="compact-sm" variant="default" onClick={() => { setAccount('email'); setStatus('All') }}>Show them</Button>
          </Group>
        </Paper>
      )}

      <Group wrap="wrap">
        <TextInput placeholder="Name, code, email, phone" leftSection={<IconSearch size={16} />} value={search}
          onChange={e => setSearch(e.currentTarget.value)} w={260} />
        <Select placeholder="All states" clearable w={150} value={stateId}
          data={(states.data ?? []).map(st => ({ value: st.id, label: st.name }))}
          onChange={v => { setStateId(v); setDistrictId(null); setClinicId(null) }} />
        <Select placeholder="All districts" clearable searchable w={170} value={districtId} data={districtOptions}
          onChange={v => { setDistrictId(v); setClinicId(null) }} />
        <Select placeholder="All clinics" clearable searchable w={200} value={clinicId} data={clinicChoices} onChange={setClinicId} />
        {dutiesHere.size > 1 && (
          <Select placeholder="Every rota" clearable w={170} value={duty} onChange={setDuty}
            data={DUTIES.filter(d => dutiesHere.has(d)).map(d => ({ value: d, label: DUTY_LABEL[d] }))} />
        )}
        <Select placeholder="Any role" clearable w={170} value={role} onChange={setRole}
          data={ROLES.map(r => ({ value: r.value, label: r.label }))} />
        <Select placeholder="Any sign-in" clearable w={220} value={account} data={ACCOUNT_FILTERS}
          onChange={v => setAccount(v as AccountFilter | null)} />
        <Select placeholder="Any preference" clearable w={200} value={flag} data={FLAG_FILTERS}
          onChange={v => setFlag(v as FlagFilter | null)} />
        {filtered && <Button variant="subtle" size="compact-sm" leftSection={<IconFilterOff size={14} />} onClick={clearFilters}>Clear filters</Button>}
        <Text size="sm" c="dimmed">{rows.length} of {people.data!.length} shown</Text>
      </Group>

      <Paper className="panel">
        <Table.ScrollContainer minWidth={900}>
          <Table highlightOnHover verticalSpacing={6} style={{ fontVariantNumeric: 'tabular-nums' }}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th fw={500} c="var(--text-2)">Code</Table.Th>
                <Table.Th fw={500} c="var(--text-2)">Name</Table.Th>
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
                <Table.Tr><Table.Td colSpan={8}><Text c="dimmed" ta="center" py="md">Nobody matches.</Text></Table.Td></Table.Tr>
              )}
              {rows.map(p => (
                <Table.Tr key={p.id} opacity={p.status === 'Left' ? 0.55 : 1}>
                  <Table.Td><Text size="sm" c="var(--text-2)">{p.code}</Text></Table.Td>
                  <Table.Td>
                    <Text fw={500} size="sm">{p.name}</Text>
                    {onRota(p.role) && p.duty !== 'Primary' && <Badge size="xs" variant="light" mr={4}>{dutyText(p)}</Badge>}
                    {p.role !== 'Officer' && (
                      <Badge size="xs" variant="light" color="gray">
                        {p.role === 'Supervisor' ? 'Supervisor, not on rota' : 'Admin'}
                      </Badge>
                    )}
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
                    {!onRota(p.role) ? <Text span size="sm" c="dimmed">Not on rota</Text> : <>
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
                      {p.email && p.enabled && p.status !== 'Left' && (
                        <Tooltip label={p.invited ? 'Send a new temporary password' : 'Send the invite'}>
                          <ActionIcon variant="subtle" aria-label="Send new temporary password"
                            loading={resend.isPending && resend.variables?.id === p.id}
                            onClick={() => modals.openConfirmModal({
                              title: `${p.invited ? 'New temporary password' : 'Invite'} for ${p.name}?`,
                              children: <Text size="sm">{p.invited
                                ? 'Their current password stops working. They’ll choose a new one when they sign in.'
                                : `They get a temporary password at ${p.email}.`}</Text>,
                              labels: { confirm: 'Send', cancel: 'Cancel' },
                              onConfirm: () => resend.mutate(p),
                            })}>
                            <IconMailForward size={18} />
                          </ActionIcon>
                        </Tooltip>
                      )}
                      {!onRota(p.role) ? null : p.status === 'OnCall' ? (
                        <>
                          <Tooltip label="Exclude for a while (e.g. maternity leave)">
                            <ActionIcon variant="subtle" color="gray" aria-label="Exclude"
                              onClick={() => setChanging({ person: p, to: 'Excluded' })}>
                              <IconPlayerPause size={18} />
                            </ActionIcon>
                          </Tooltip>
                          <Tooltip label="Mark as left (moved out / resigned)">
                            <ActionIcon variant="subtle" color="gray" aria-label="Mark as left"
                              onClick={() => setChanging({ person: p, to: 'Left' })}>
                              <IconDoorExit size={18} />
                            </ActionIcon>
                          </Tooltip>
                        </>
                      ) : (
                        <Tooltip label="Put back on call">
                          <ActionIcon variant="subtle" color="gray" aria-label="Put back on call"
                            loading={backOnCall.isPending && backOnCall.variables?.id === p.id}
                            onClick={() => backOnCall.mutate(p)}>
                            <IconUserCheck size={18} />
                          </ActionIcon>
                        </Tooltip>
                      )}
                      {onRota(p.role) && (p.status !== 'Left' || p.email) && p.id !== meId && (
                        <Tooltip label="Transfer to another hospital">
                          <ActionIcon variant="subtle" color="gray" aria-label="Transfer to another hospital" onClick={() => setTransferring(p)}>
                            <IconBuildingHospital size={18} />
                          </ActionIcon>
                        </Tooltip>
                      )}
                      <ActionIcon variant="subtle" aria-label="Edit" onClick={() => setEditing({ person: p, value: toUpsert(p) })}>
                        <IconEdit size={18} />
                      </ActionIcon>
                      <ActionIcon variant="subtle" color="gray" aria-label="Delete" onClick={() => modals.openConfirmModal({
                        title: `Delete ${p.name}?`,
                        children: <Text size="sm">Only for mistakes – this also removes their sign-in and leave. If they moved out, use "Mark as left" so their history is kept.</Text>,
                        labels: { confirm: 'Delete', cancel: 'Cancel' },
                        confirmProps: { color: 'red' },
                        onConfirm: () => remove.mutate(p.id),
                      })}>
                        <IconTrash size={18} />
                      </ActionIcon>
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
  duty: p.duty, department: p.department, managesDuties: p.managesDuties ?? [],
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

/** Moves an officer to another hospital: their sign-in, phone and ETAP profile go with them; this record stays as Left. */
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
            <List.Item><b>There:</b> they're added as an officer, with the same sign-in, phone number and ETAP profile. Their tally starts at zero, and that hospital's admin can set it, their clinic and their role.</List.Item>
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
  const meId = me?.accountId
  const isSelf = !!person && person.id === meId
  const [v, setV] = useState(editing.value)
  const set = <K extends keyof UpsertPerson>(k: K, value: UpsertPerson[K]) => setV(s => ({ ...s, [k]: value }))
  const rota = onRota(v.role)
  const noLogin = loginOptional(v) && !v.email.trim()
  const willInvite = !noLogin && !person?.invited && (!rota || v.status !== 'Left')
  // An admin who runs some rotas only adds people to those; giving someone rotas to run is for whoever runs them all.
  const myDuties = me?.duties ?? DUTIES
  const allDuties = me?.duties == null
  const roles = allDuties ? ROLES : ROLES.filter(r => r.value !== 'Supervisor')

  const save = useMutation({
    mutationFn: () => {
      // Rota status (on call / excluded / left) is for officers; a supervisor who leaves is switched off with "Can sign in".
      const body = rota ? { ...v, email: v.email.trim() }
        : { ...v, email: v.email.trim(), status: 'OnCall' as const, statusReason: null, excludedUntil: null }
      return person ? api.admin.updatePerson(person.id, body) : api.admin.createPerson(body)
    },
    onSuccess: r => {
      onSaved()
      onClose()
      if (r.invite) onInvited(v.name, v.email.trim().toLowerCase(), r.invite)
      else notifyOk(`${v.name} saved.`)
    },
  })

  return (
    <Modal opened onClose={onClose} title={person ? `Edit ${person.name}` : 'Add person'} size="lg">
      <form onSubmit={e => { e.preventDefault(); save.mutate() }}>
        <Stack>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <TextInput label="Name" required value={v.name} onChange={e => set('name', e.currentTarget.value)} data-autofocus />
            <TextInput label="Code" description="Leave blank to assign the next D-number" value={v.code ?? ''}
              onChange={e => set('code', e.currentTarget.value || null)} maxLength={32} />
          </SimpleGrid>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <TextInput label="Email" type="email" required={!loginOptional(v)} value={v.email} onChange={e => set('email', e.currentTarget.value)}
              maxLength={254} description={noLogin ? 'Optional for this rota: without one they stay on the rota but can’t sign in; you enter their leave.'
                : willInvite ? 'Their sign-in. Saving sends them a temporary password.' : 'Their sign-in.'} />
            <TextInput label="Phone" value={v.phone ?? ''} onChange={e => set('phone', e.currentTarget.value || null)} maxLength={32} />
          </SimpleGrid>
          <Stack gap={4}>
            <Text fw={500} size="sm">Role</Text>
            <SegmentedControl value={v.role} onChange={x => set('role', x as AccountRole)} disabled={isSelf}
              data={roles.map(r => ({ value: r.value, label: r.label }))} />
            <Text size="xs" c="dimmed">{isSelf ? "You can't change your own role." : ROLES.find(r => r.value === v.role)?.help}</Text>
          </Stack>
          {rota && (
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <Select label="Rota" description="Each rota has its own periods, leave and publish." allowDeselect={false}
                data={myDuties.map(d => ({ value: d, label: DUTY_LABEL[d] }))} value={v.duty}
                onChange={x => setV(s => ({ ...s, duty: x as Duty, department: hasDepartment(x as Duty) ? s.department : null }))} />
              {hasDepartment(v.duty) && (
                <Stack gap={4}>
                  <Text fw={500} size="sm">Department</Text>
                  <SegmentedControl value={v.department ?? ''} onChange={x => set('department', x as Department)}
                    data={[{ value: 'Omfs', label: 'OMFS' }, { value: 'Paeds', label: 'PAEDS' }]} />
                </Stack>
              )}
            </SimpleGrid>
          )}
          {allDuties && (v.role === 'Admin' || v.role === 'Supervisor') && (
            <Chip.Group multiple value={v.managesDuties} onChange={x => set('managesDuties', x as Duty[])}>
              <Text size="sm" fw={500}>{v.role === 'Admin' ? 'Also runs these rotas' : 'Runs these rotas'}</Text>
              <Text size="xs" c="dimmed">
                {v.role === 'Admin' ? 'An admin always runs their own rota. ' : 'None ticked: every rota. '}
                They see and change only these rotas' periods and people.
              </Text>
              <Group gap={6}>
                {DUTIES.filter(d => v.role === 'Supervisor' || d !== v.duty).map(d => <Chip key={d} value={d} size="xs">{DUTY_LABEL[d]}</Chip>)}
              </Group>
            </Chip.Group>
          )}
          {person && (
            <Switch label="Can sign in" checked={v.enabled} disabled={isSelf} onChange={e => set('enabled', e.currentTarget.checked)}
              description={isSelf ? "You can't disable yourself." : 'Switching it off signs them out straight away.'} />
          )}
          {rota && (
            <Select label="Clinic" required={!person && v.duty === 'Primary'}
              placeholder={clinics.length ? 'Pick a clinic' : 'Add clinics first (Clinics & districts)'}
              data={clinicOptions(clinics)} value={v.clinicId} onChange={id => set('clinicId', id)} clearable={!!person} searchable />
          )}
          {rota && <>
          <Stack gap={4}>
            <Text fw={500} size="sm">Status</Text>
            <SegmentedControl value={v.status} onChange={x => set('status', x as OfficerStatus)} data={[
              { value: 'OnCall', label: 'On call' },
              { value: 'Excluded', label: 'Excluded (temporary)' },
              { value: 'Left', label: 'Left' },
            ]} />
          </Stack>
          <StatusFields status={v.status} reason={v.statusReason} until={v.excludedUntil}
            onReason={x => set('statusReason', x)} onUntil={x => set('excludedUntil', x)} />
          <Group>
            <Checkbox label="Prefers weekends / public holidays" checked={v.preferWeekendHoliday}
              onChange={e => set('preferWeekendHoliday', e.currentTarget.checked)} />
            <Checkbox label="Takes extra shifts" checked={v.extraShift} onChange={e => set('extraShift', e.currentTarget.checked)} />
          </Group>
          <NumberInput label="Weekend weight" description="Higher = larger share of weekend/PH shifts (1–5)" min={1} max={5}
            value={v.weekendWeight} onChange={x => set('weekendWeight', Number(x) || 1)} w={200} />
          <Stack gap={6}>
            <Chip.Group multiple value={v.blockedWeekdays.map(String)}
              onChange={x => set('blockedWeekdays', x.map(Number).sort((a, b) => a - b))}>
              <Text size="sm" fw={500}>Can never be on call on</Text>
              <Text size="xs" c="dimmed">
                For example an officer who works in another state, where Sunday is a working day. The rota never gives them these days.
                No leave points are used.
              </Text>
              <Group gap={6}>
                {[1, 2, 3, 4, 5, 6, 0].map(d => <Chip key={d} value={String(d)} size="xs">{WEEKDAYS[d].slice(0, 3)}</Chip>)}
              </Group>
            </Chip.Group>
            {v.blockedWeekdays.length > 0 && (
              <TextInput label="Reason" placeholder="e.g. Works in Kedah" maxLength={200} value={v.blockedReason ?? ''}
                onChange={e => set('blockedReason', e.currentTarget.value || null)} />
            )}
          </Stack>
          </>}
          {save.error && <Text c="red" size="sm">{save.error.message}</Text>}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending}
              disabled={!v.name.trim() || (!v.email.trim() && !loginOptional(v)) || (!person && rota && v.duty === 'Primary' && !v.clinicId)
                || (rota && hasDepartment(v.duty) && !v.department)
                || (rota && v.status !== 'OnCall' && !v.statusReason?.trim())}>
              {willInvite ? (person ? 'Save and invite' : 'Add and invite') : 'Save'}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
