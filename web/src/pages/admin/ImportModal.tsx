import { Alert, Badge, Button, FileButton, Group, List, Modal, Paper, Stack, Table, Text, Textarea } from '@mantine/core'
import { useMutation } from '@tanstack/react-query'
import { IconAlertTriangle, IconDownload, IconUpload } from '@tabler/icons-react'
import { useState } from 'react'
import { api, type Clinic, type ImportResult } from '../../api'
import { ACCESS_LABEL, DEPARTMENT_LABEL, DUTY_LABEL, notifyError, notifyOk } from '../../lib'
import type { IssuedLogin } from './TempPasswords'

const HEADER = ['Name', 'Code', 'Email', 'Role', 'Rota', 'Department', 'Phone', 'State', 'District', 'Clinic']

const csvField = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** Header plus two example rows placed in a real clinic, so the file shows the expected spelling. */
function downloadTemplate(clinics: Clinic[]) {
  const c = clinics[0]
  const place = c ? [c.state, c.district, c.name] : ['Perlis', 'Kangar', 'KP KANGAR']
  const rows = [
    HEADER,
    ['Dr Ahmad bin Ali', '', 'ahmad@example.com', 'Staff', 'First caller', '', '012-3456789', ...place],
    ['Dr Siti binti Abu', 'D050', 'siti@example.com', 'Supervisor', 'Second caller', 'OMFS', '', '', '', ''],
    ['Dr Lim Wei', '', 'lim@example.com', 'Staff', 'Specialist', 'PAEDS', '', '', '', ''],
    ['Rosnah binti Omar', '', '', 'Staff', 'DSA', '', '', ...place],
    ['Puan Aida', '', 'aida@example.com', 'Supervisor', 'Not on call', '', '', '', '', ''],
  ]
  const blob = new Blob(['﻿' + rows.map(r => r.map(csvField).join(',')).join('\r\n') + '\r\n'], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'people-template.csv'
  a.click()
  URL.revokeObjectURL(a.href)
}

/** People from a CSV file (or a paste from a spreadsheet): checked first, then added all at once. */
export function ImportModal({ clinics, onClose, onSaved, onIssued }: {
  clinics: Clinic[]; onClose: () => void; onSaved: () => void; onIssued: (logins: IssuedLogin[]) => void
}) {
  const [csv, setCsv] = useState('')
  const [checked, setChecked] = useState<{ csv: string; result: ImportResult } | null>(null)

  const check = useMutation({
    mutationFn: (text: string) => api.admin.importPeople(text, false),
    onSuccess: (result, text) => setChecked({ csv: text, result }),
    onError: e => notifyError(e, 'Could not check the file'),
  })
  const commit = useMutation({
    mutationFn: () => api.admin.importPeople(csv, true),
    onSuccess: result => {
      if (!result.committed) { setChecked({ csv, result }); return }
      onSaved()
      onClose()
      notifyOk(`${result.added} people added${result.invited ? `, ${result.invited} invited` : ''}.`)
      if (result.passwords.length) onIssued(result.passwords)
    },
    onError: e => notifyError(e, 'Import failed'),
  })

  const load = async (file: File | null) => {
    if (!file) return
    const text = await file.text()
    setCsv(text)
    check.mutate(text)
  }

  const result = checked?.csv === csv ? checked.result : null
  const problems = result ? result.rows.filter(r => r.errors.length).length : 0
  // Every problem on its own line, so the reason is visible without scrolling through the table.
  const errors = result ? result.rows.flatMap(r => r.errors.map(e => ({ ...e, line: r.line, name: r.name }))) : []
  const ready = !!result && result.fileErrors.length === 0 && result.rows.length > 0 && problems === 0

  return (
    <Modal opened onClose={onClose} title="Import people" size="xl">
      <Stack>
        <Text size="sm">
          One person per row with the columns <b>{HEADER.join(', ')}</b>. Rota is First caller, Second caller, Specialist or DSA
          (blank: First caller); second callers and specialists need a Department, OMFS or PAEDS.
          First callers need an Email and a State, District and Clinic, which must already exist under <i>Clinics &amp; districts</i>.
          On the other rotas these can be blank: someone with no email is on the rota without a sign-in, and you enter their leave.
          Everyone with an email is invited (Role: Officer, Admin or Supervisor, default Officer). A blank Code gets the next D-number.
          Nothing is added unless every row is valid. Blank rows are skipped.
        </Text>
        <Group>
          <Button variant="default" leftSection={<IconDownload size={16} />} onClick={() => downloadTemplate(clinics)}>
            Download template
          </Button>
          <FileButton onChange={load} accept=".csv,text/csv,text/plain">
            {props => <Button {...props} leftSection={<IconUpload size={16} />} loading={check.isPending}>Choose CSV file</Button>}
          </FileButton>
        </Group>
        <Textarea label="Or paste the rows (with the header), e.g. copied from Excel" autosize minRows={4} maxRows={10}
          value={csv} onChange={e => setCsv(e.currentTarget.value)} styles={{ input: { fontFamily: 'monospace', fontSize: 12 } }} />

        {result && result.fileErrors.length > 0 && (
          <Alert color="red" icon={<IconAlertTriangle size={18} />}>
            <List size="sm">{result.fileErrors.map(e => <List.Item key={e}>{e}</List.Item>)}</List>
          </Alert>
        )}
        {errors.length > 0 && (
          <Alert color="red" icon={<IconAlertTriangle size={18} />}
            title={`${errors.length} problem${errors.length > 1 ? 's' : ''} to fix in the file, then check again`}>
            <Stack gap={6}>
              {errors.map((e, i) => (
                <div key={i}>
                  <Text size="sm" fw={500}>
                    Row {e.line}, column {e.letter} ({e.column}){e.name && <Text span size="sm" c="dimmed" fw={400}>, {e.name}</Text>}
                  </Text>
                  <Text size="sm">{e.message}</Text>
                </div>
              ))}
            </Stack>
          </Alert>
        )}
        {result && result.rows.length > 0 && (
          <>
            <Text size="sm" fw={500} c={problems ? 'red' : 'green'}>
              {result.rows.length} people{problems ? `, ${problems} with problems (listed above, and at the top of the table)` : ', all ready'}
            </Text>
            <Paper className="panel">
              <Table.ScrollContainer minWidth={760} mah={360}>
                <Table verticalSpacing={4} stickyHeader style={{ fontVariantNumeric: 'tabular-nums' }}>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th fw={500} c="var(--text-2)">Row</Table.Th><Table.Th fw={500} c="var(--text-2)">Name</Table.Th><Table.Th fw={500} c="var(--text-2)">Problems</Table.Th><Table.Th fw={500} c="var(--text-2)">Sign-in</Table.Th>
                      <Table.Th fw={500} c="var(--text-2)">Rota</Table.Th><Table.Th fw={500} c="var(--text-2)">Clinic</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {[...result.rows].sort((a, b) => Number(!a.errors.length) - Number(!b.errors.length) || a.line - b.line).map(r => (
                      <Table.Tr key={r.line} bg={r.errors.length ? 'var(--mantine-color-red-light)' : undefined}>
                        <Table.Td>{r.line}</Table.Td>
                        <Table.Td fw={500}>{r.name || '–'}{r.code && <Text size="xs" c="dimmed">{r.code}</Text>}</Table.Td>
                        <Table.Td>
                          {r.errors.length
                            ? <List size="xs" c="red">{r.errors.map((e, i) => <List.Item key={i}><b>{e.column}:</b> {e.message}</List.Item>)}</List>
                            : <Text size="xs" c="green">OK</Text>}
                        </Table.Td>
                        <Table.Td>
                          {r.email
                            ? <><Text size="sm">{r.email}</Text>{r.role && r.role !== 'Officer' && <Badge size="xs" color="gray" variant="light">{ACCESS_LABEL[r.role]}</Badge>}</>
                            : <Text size="sm" c="dimmed">{r.duty === 'Primary' ? 'No invite' : 'No sign-in'}</Text>}
                        </Table.Td>
                        <Table.Td>
                          {r.onRota ? DUTY_LABEL[r.duty] : 'Not on call'}
                          {r.department && <Text size="xs" c="dimmed">{DEPARTMENT_LABEL[r.department]}</Text>}
                        </Table.Td>
                        <Table.Td>
                          {r.clinic ?? '–'}
                          {(r.district || r.state) && <Text size="xs" c="dimmed">{[r.district, r.state].filter(Boolean).join(', ')}</Text>}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </Paper>
          </>
        )}

        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          {ready
            ? <Button onClick={() => commit.mutate()} loading={commit.isPending}>Add {result.rows.length} people</Button>
            : <Button onClick={() => check.mutate(csv)} loading={check.isPending} disabled={!csv.trim()}>Check</Button>}
        </Group>
      </Stack>
    </Modal>
  )
}
