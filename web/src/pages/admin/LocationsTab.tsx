import { ActionIcon, Button, Chip, Grid, Group, Menu, Modal, Paper, ScrollArea, Select, Stack, Table, Text, TextInput, UnstyledButton } from '@mantine/core'
import { modals } from '@mantine/modals'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IconChevronRight, IconDots, IconEdit, IconPlus, IconSearch, IconTrash } from '@tabler/icons-react'
import { useMemo, useRef, useState } from 'react'
import { api, type Clinic, type State } from '../../api'
import { isMaster, useMe } from '../../auth'
import { ErrorBox, Loading } from '../../components/common'
import { notifyError, notifyOk } from '../../lib'

type Level = 'state' | 'district' | 'clinic'

/** What the add/edit dialog is about. parentId: the state of a district, the district of a clinic. */
interface Form { level: Level; id: string | null; name: string; parentId: string | null }

/** Which part of the tree the clinic list shows. */
type Scope = { kind: 'all' } | { kind: 'state'; id: string } | { kind: 'district'; id: string }

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * State -> district -> clinic, where people work. Clinics are shared by every hospital; states and districts are the
 * masters' to change. People counts are for the current hospital.
 */
export function LocationsTab() {
  const qc = useQueryClient()
  const me = useMe().data
  const master = isMaster(me)
  const states = useQuery({ queryKey: ['admin', 'states'], queryFn: api.admin.states })
  const clinics = useQuery({ queryKey: ['admin', 'clinics'], queryFn: api.admin.clinics })
  const facilities = useQuery({ queryKey: ['facilities'], queryFn: api.facilities })
  const [picked, setPicked] = useState<Scope | null>(null)
  const [search, setSearch] = useState('')
  const [form, setForm] = useState<Form | null>(null)

  // Start on the state of the hospital being worked in: that's where its people's clinics are.
  const homeState = facilities.data?.find(f => f.id === me?.facility?.id)?.stateId
  const scope: Scope = useMemo(() => picked ?? (homeState ? { kind: 'state', id: homeState } : { kind: 'all' }), [picked, homeState])

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'states'] })
    qc.invalidateQueries({ queryKey: ['admin', 'clinics'] })
    qc.invalidateQueries({ queryKey: ['admin', 'people'] })
  }
  const remove = useMutation({
    mutationFn: ({ level, id }: { level: Level; id: string; name: string }) =>
      level === 'state' ? api.admin.deleteState(id) : level === 'district' ? api.admin.deleteDistrict(id) : api.admin.deleteClinic(id),
    onSuccess: (_, x) => {
      refresh()
      notifyOk(`${x.name} removed.`)
      if (picked && picked.kind !== 'all' && picked.id === x.id) setPicked({ kind: 'all' })
    },
    onError: e => notifyError(e, 'Could not remove'),
  })
  const confirmRemove = (level: Level, id: string, name: string, detail: string) => modals.openConfirmModal({
    title: `Remove ${name}?`,
    children: <Text size="sm">{detail}</Text>,
    labels: { confirm: 'Remove', cancel: 'Cancel' },
    confirmProps: { color: 'red' },
    onConfirm: () => remove.mutate({ level, id, name }),
  })

  const rows = useMemo(() => {
    const stateOf = new Map((states.data ?? []).flatMap(s => s.districts.map(d => [d.id, s.id] as const)))
    const q = search.trim().toLowerCase()
    return (clinics.data ?? []).filter(c =>
      (scope.kind === 'all' || (scope.kind === 'state' ? stateOf.get(c.districtId) === scope.id : c.districtId === scope.id))
      && (!q || c.name.toLowerCase().includes(q) || c.district.toLowerCase().includes(q)))
  }, [clinics.data, states.data, scope, search])

  if (states.isLoading || clinics.isLoading) return <Loading />
  if (states.error || clinics.error) return <ErrorBox error={states.error ?? clinics.error} />

  const allClinics = clinics.data!
  const scopeName = scope.kind === 'all' ? 'All states'
    : scope.kind === 'state' ? states.data!.find(s => s.id === scope.id)?.name
    : states.data!.flatMap(s => s.districts).find(d => d.id === scope.id)?.name
  // A new clinic goes into the district being looked at.
  const newClinicDistrict = scope.kind === 'district' ? scope.id : null

  const all = scope.kind === 'all'
  return (
    <Stack gap="md">
      <Grid gap="md">
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Paper className="panel" p="xs">
            <Group justify="space-between" px={10} pt={4} pb="xs" mih={44}>
              <Text fw={600}>States and districts</Text>
              {master && <Button size="compact-sm" variant="subtle" leftSection={<IconPlus size={14} />}
                onClick={() => setForm({ level: 'state', id: null, name: '', parentId: null })}>Add state</Button>}
            </Group>
            <ScrollArea.Autosize mah={600}>
              <div className={`loc-row plain${all ? ' active' : ''}`}>
                <UnstyledButton onClick={() => setPicked({ kind: 'all' })} aria-current={all || undefined}>All states</UnstyledButton>
                <span className="loc-count">{allClinics.length}</span>
              </div>
              {states.data!.map(s => (
                <StateBranch key={s.id} state={s} clinics={allClinics} scope={scope} master={master} onPick={setPicked}
                  onAddDistrict={() => setForm({ level: 'district', id: null, name: '', parentId: s.id })}
                  onEdit={(level, id, name, parentId) => setForm({ level, id, name, parentId })}
                  onRemove={confirmRemove} />
              ))}
            </ScrollArea.Autosize>
          </Paper>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 8 }}>
          <Paper className="panel">
            <Group justify="space-between" px="md" py="sm" gap="sm">
              <div>
                <Text fw={600}>{scopeName}</Text>
                <Text size="sm" c="dimmed">{plural(rows.length, 'clinic')}</Text>
              </div>
              <Group gap="xs" className="loc-tools">
                <TextInput aria-label="Find a clinic or district" placeholder="Find a clinic" leftSection={<IconSearch size={16} />} value={search}
                  onChange={e => setSearch(e.currentTarget.value)} />
                <Button leftSection={<IconPlus size={16} />}
                  onClick={() => setForm({ level: 'clinic', id: null, name: '', parentId: newClinicDistrict })}>Add clinic</Button>
              </Group>
            </Group>
            <Table.ScrollContainer minWidth={300}>
              <Table highlightOnHover verticalSpacing={6} style={{ fontVariantNumeric: 'tabular-nums' }}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th fw={500} c="var(--text-2)">Clinic</Table.Th>
                    <Table.Th fw={500} c="var(--text-2)">District</Table.Th>
                    <Table.Th ta="right" fw={500} c="var(--text-2)">People</Table.Th>
                    <Table.Th w={90} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {rows.map(c => (
                    <Table.Tr key={c.id}>
                      <Table.Td fw={500}>{c.name}</Table.Td>
                      <Table.Td><Text size="sm">{c.district}<Text span size="xs" c="dimmed">, {c.state}</Text></Text></Table.Td>
                      <Table.Td ta="right">{c.people || <Text span c="dimmed">0</Text>}</Table.Td>
                      <Table.Td>
                        <Group gap={4} justify="flex-end" wrap="nowrap">
                          <ActionIcon variant="subtle" aria-label={`Edit ${c.name}`}
                            onClick={() => setForm({ level: 'clinic', id: c.id, name: c.name, parentId: c.districtId })}><IconEdit size={18} /></ActionIcon>
                          <ActionIcon variant="subtle" color="gray" aria-label={`Remove ${c.name}`}
                            onClick={() => confirmRemove('clinic', c.id, c.name, c.people
                              ? `${c.people === 1 ? '1 person' : `${c.people} people`} will be left without a clinic.` : 'Nobody here uses it.')}>
                            <IconTrash size={18} />
                          </ActionIcon>
                        </Group>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                  {rows.length === 0 && (
                    <Table.Tr><Table.Td colSpan={4}><Text size="sm" c="dimmed" ta="center" py="lg">
                      {search ? 'No clinic matches.' : 'No clinics here yet.'}
                    </Text></Table.Td></Table.Tr>
                  )}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Paper>
        </Grid.Col>
      </Grid>

      {form && <LocationModal form={form} states={states.data!} onClose={() => setForm(null)} onSaved={refresh} />}
    </Stack>
  )
}

function StateBranch({ state: s, clinics, scope, master, onPick, onAddDistrict, onEdit, onRemove }: {
  state: State; clinics: Clinic[]; scope: Scope; master: boolean; onPick: (s: Scope) => void; onAddDistrict: () => void
  onEdit: (level: Level, id: string, name: string, parentId: string | null) => void
  onRemove: (level: Level, id: string, name: string, detail: string) => void
}) {
  const count = (districtId: string) => clinics.filter(c => c.districtId === districtId).length
  const total = s.districts.reduce((n, d) => n + count(d.id), 0)
  const picked = scope.kind === 'state' && scope.id === s.id
  const open = picked || (scope.kind === 'district' && s.districts.some(d => d.id === scope.id))
  return (
    <div>
      <div className={`loc-row state${master ? '' : ' plain'}${picked ? ' active' : ''}`}>
        <UnstyledButton onClick={() => onPick({ kind: 'state', id: s.id })} aria-expanded={open} aria-current={picked || undefined}>
          <IconChevronRight size={14} style={{ verticalAlign: -2, marginRight: 4, transform: open ? 'rotate(90deg)' : undefined }} />{s.name}
        </UnstyledButton>
        <span className="loc-count">{total}</span>
        {master && <RowMenu label={s.name} onEdit={() => onEdit('state', s.id, s.name, null)}
          blocked={s.districts.length > 0 && 'Remove its districts first'} onAddDistrict={onAddDistrict}
          onRemove={() => onRemove('state', s.id, s.name, 'It has no districts.')} />}
      </div>
      {open && s.districts.map(d => {
        const on = scope.kind === 'district' && scope.id === d.id, n = count(d.id)
        return (
          <div key={d.id} className={`loc-row district${master ? '' : ' plain'}${on ? ' active' : ''}`}>
            <UnstyledButton onClick={() => onPick({ kind: 'district', id: d.id })} aria-current={on || undefined}>{d.name}</UnstyledButton>
            <span className="loc-count">{n}</span>
            {master && <RowMenu label={d.name} onEdit={() => onEdit('district', d.id, d.name, s.id)}
              blocked={n > 0 && 'Move or remove its clinics first'} onRemove={() => onRemove('district', d.id, d.name, 'It has no clinics.')} />}
          </div>
        )
      })}
      {open && s.districts.length === 0 && <Text size="sm" c="dimmed" pl={28} py={6}>No districts yet.</Text>}
      {open && master && (
        <Button size="compact-sm" variant="subtle" ml={18} my={4} leftSection={<IconPlus size={14} />} onClick={onAddDistrict}>Add district</Button>
      )}
    </div>
  )
}

/** blocked: why it can't be removed yet. */
function RowMenu({ label, blocked, onEdit, onRemove, onAddDistrict }: {
  label: string; blocked: string | false; onEdit: () => void; onRemove: () => void; onAddDistrict?: () => void
}) {
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target><ActionIcon variant="subtle" color="gray" aria-label={`More for ${label}`}><IconDots size={16} /></ActionIcon></Menu.Target>
      <Menu.Dropdown>
        {onAddDistrict && <Menu.Item leftSection={<IconPlus size={16} />} onClick={onAddDistrict}>Add district</Menu.Item>}
        <Menu.Item leftSection={<IconEdit size={16} />} onClick={onEdit}>Edit</Menu.Item>
        <Menu.Item color="red" leftSection={<IconTrash size={16} />} disabled={!!blocked} onClick={onRemove}>
          Remove{blocked && <Text size="xs" c="dimmed">{blocked}</Text>}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

function LocationModal({ form: initial, states, onClose, onSaved }: {
  form: Form; states: State[]; onClose: () => void; onSaved: () => void
}) {
  const [form, setForm] = useState(initial)
  // A state's weekly rest days decide working day vs rest day on ETAP claims (Fri + Sat in Kedah, Kelantan, Terengganu).
  const [weekend, setWeekend] = useState<string[]>(() =>
    (initial.id ? states.find(s => s.id === initial.id)?.weekendDays ?? [0, 6] : [0, 6]).map(String))
  const { level, id, name, parentId } = form
  const nameRef = useRef<HTMLInputElement>(null)
  const save = useMutation({
    mutationFn: async (_again: boolean) => {
      const days = weekend.map(Number)
      if (level === 'state') await (id ? api.admin.updateState(id, name, days) : api.admin.createState(name, days))
      else if (level === 'district') await (id ? api.admin.updateDistrict(id, name, parentId!) : api.admin.createDistrict(name, parentId!))
      else await (id ? api.admin.updateClinic(id, { name, districtId: parentId! }) : api.admin.createClinic({ name, districtId: parentId! }))
    },
    onSuccess: (_, again) => {
      onSaved()
      notifyOk(`${name.trim()} saved.`)
      if (again) { setForm({ ...form, name: '' }); nameRef.current?.focus() } else onClose()
    },
  })
  const ready = !!name.trim() && (level === 'state' || !!parentId)
  const parentData = level === 'district' ? states.map(s => ({ value: s.id, label: s.name }))
    : level === 'clinic' ? states.map(s => ({ group: s.name, items: s.districts.map(d => ({ value: d.id, label: d.name })) }))
    : []

  return (
    <Modal opened onClose={onClose} title={id ? `Edit ${initial.name}` : `Add a ${level}`}>
      <form onSubmit={e => { e.preventDefault(); save.mutate(false) }}>
        <Stack>
          {level !== 'state' && (
            <Select label={level === 'clinic' ? 'District' : 'State'} data={parentData} value={parentId} searchable required
              placeholder={level === 'clinic' ? 'Pick a district' : 'Pick a state'} nothingFoundMessage="Nothing matches"
              onChange={p => setForm({ ...form, parentId: p })} />
          )}
          <TextInput label={`${level[0].toUpperCase()}${level.slice(1)} name`} ref={nameRef} required data-autofocus value={name} onChange={e => setForm({ ...form, name: e.currentTarget.value })}
            placeholder={level === 'clinic' ? 'Klinik Pergigian Beseri' : level === 'district' ? 'Kangar' : 'Perlis'}
            maxLength={level === 'clinic' ? 100 : 50} />
          {level === 'state' && (
            <Stack gap={4}>
              <Text size="sm" fw={500}>Weekly rest days</Text>
              <Chip.Group multiple value={weekend} onChange={setWeekend}>
                <Group gap={6}>
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => <Chip key={d} value={String(i)} size="xs">{d}</Chip>)}
                </Group>
              </Chip.Group>
              <Text size="xs" c="dimmed">
                Most states: Sat + Sun; Kedah, Kelantan, Terengganu: Fri + Sat. Decides weekend shifts in the rota, leave points and ETAP
                day types for this state's hospitals.{form.id && ' A change applies to rotas generated from now on; published rotas and tallies stay as they are.'}
              </Text>
            </Stack>
          )}
          {save.error && <Text c="red" size="sm">{save.error.message}</Text>}
          <Group justify="flex-end" gap="xs">
            {(id || level === 'state') && <Button variant="default" onClick={onClose}>Cancel</Button>}
            {!id && level !== 'state' && (
              <Button variant="light" px="sm" loading={save.isPending && save.variables} disabled={!ready || save.isPending} onClick={() => save.mutate(true)}>Save and add another</Button>
            )}
            <Button type="submit" px="sm" loading={save.isPending && !save.variables} disabled={!ready || save.isPending}>{id ? 'Save' : `Add ${level}`}</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
