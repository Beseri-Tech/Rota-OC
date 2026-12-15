import { Badge, Box, Button, Divider, Group, Indicator, Popover, ScrollArea, Stack, Text, ThemeIcon, UnstyledButton } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  IconArrowBackUp, IconArrowsExchange, IconBeach, IconBell, IconBug, IconCalendar, IconCalendarPlus, IconCalendarRepeat, IconCheck,
  IconChecks, IconChevronDown, IconChevronUp, IconFileSearch, IconStar, type Icon,
} from '@tabler/icons-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api, type AppNotification } from '../api'
import { buildSections, when } from './notificationRows'

// Kinds from api/Rota.Api/Services/Notifier.cs, the same icons as the app's Inbox. Teal for rota events, neutral for the rest.
const ICONS: Record<string, Icon> = {
  'published': IconCalendar, 'review': IconFileSearch, 'shift-changed': IconCalendarRepeat, 'period-open': IconCalendarPlus,
  'swap-request': IconArrowsExchange, 'swap-accepted': IconArrowsExchange, 'swap-declined': IconArrowsExchange,
  'swap-cancelled': IconArrowBackUp, 'confirmed-leave': IconBeach, 'points': IconStar, 'feedback': IconBug,
}
const NEUTRAL = new Set(['feedback', 'points'])

/** Header bell: unread count and the notices, laid out like the app's Inbox. Click opens the related page. */
export function NotificationBell() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [opened, setOpened] = useState(false)
  const [onlyUnread, setOnlyUnread] = useState(false)
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  // Every 20 s while the tab is visible (paused when hidden), and at once when the tab is focused again.
  const data = useQuery({ queryKey: ['notifications'], queryFn: api.notifications, refetchInterval: 20_000, refetchOnWindowFocus: true })

  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] })
  const readAll = useMutation({ mutationFn: api.readAllNotifications, onSuccess: refresh })
  const open = useMutation({
    mutationFn: (n: AppNotification) => (n.read ? Promise.resolve() : api.readNotification(n.id)),
    onSuccess: (_, n) => {
      refresh()
      setOpened(false)
      // Notifications sent before 3.13.0 link to "/", which is now the welcome page.
      if (n.link) navigate(n.link === '/' ? '/home' : n.link)
    },
  })

  const unread = data.data?.unread ?? 0
  const items = data.data?.items ?? []
  const now = data.dataUpdatedAt   // the fetch time: stable across renders, and there are no rows before the first fetch
  const sections = buildSections(onlyUnread ? items.filter(n => !n.read) : items, now)

  const line = (n: AppNotification, sub = false) => {
    const Glyph = ICONS[n.kind] ?? IconBell
    const neutral = NEUTRAL.has(n.kind) || !ICONS[n.kind]
    return (
      <UnstyledButton key={n.id} onClick={() => open.mutate(n)} px="md" py="sm" w="100%"
        aria-label={`${n.read ? '' : 'Unread. '}${n.title}`}
        // Unread: tinted row with a teal edge, coloured icon, bold title. Read: plain row, grey icon, muted text.
        style={{ position: 'relative', background: n.read ? undefined : 'var(--brand-soft)' }}>
        {!n.read && <Box pos="absolute" left={0} top={8} bottom={8} w={3} style={{ background: 'var(--brand)', borderRadius: 2 }} />}
        <Group gap="sm" wrap="nowrap" align="flex-start">
          {sub ? <Box w={34} style={{ flex: 'none' }} /> : (
            <Indicator disabled={n.read} color="var(--brand)" size={9} offset={3} withBorder>
              <ThemeIcon size={34} radius="md" variant="light" color={n.read || neutral ? 'gray' : 'cyan'}>
                <Glyph size={18} stroke={1.75} />
              </ThemeIcon>
            </Indicator>
          )}
          <Box style={{ flex: 1, minWidth: 0 }}>
            <Group justify="space-between" gap="xs" wrap="nowrap" align="flex-start">
              <Text size="sm" fw={n.read ? 400 : 700} c={n.read ? 'dimmed' : undefined}>{n.title}</Text>
              <Text size="xs" fw={n.read ? 400 : 600} c={n.read ? 'dimmed' : 'var(--brand)'} style={{ whiteSpace: 'nowrap' }}>
                {when(n.createdAt, now)}
              </Text>
            </Group>
            {n.body && <Text size="xs" c="dimmed" mt={2} lineClamp={n.read ? 2 : 3} style={{ whiteSpace: 'pre-line' }}>{n.body}</Text>}
          </Box>
        </Group>
      </UnstyledButton>
    )
  }

  const filter = (on: boolean, label: string, press: () => void) => (
    <Button size="compact-xs" radius="xl" variant={on ? 'filled' : 'default'} color="dark" onClick={press} aria-pressed={on}>{label}</Button>
  )

  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-end" width="min(400px, calc(100vw - 24px))" shadow="md" withinPortal>
      <Popover.Target>
        <Indicator label={unread > 9 ? '9+' : unread} size={16} color="red" disabled={unread === 0} offset={4}>
          <UnstyledButton className="nav-link" aria-label={`Notifications (${unread} unread)`} onClick={() => setOpened(o => !o)}>
            <IconBell size={20} stroke={1.75} />
          </UnstyledButton>
        </Indicator>
      </Popover.Target>
      <Popover.Dropdown p={0}>
        <Group justify="space-between" px="md" pt="sm" pb="xs">
          <Text fw={700}>Notifications</Text>
          <Button variant="subtle" size="compact-xs" leftSection={<IconChecks size={14} />} disabled={unread === 0}
            loading={readAll.isPending} onClick={() => readAll.mutate()}>Mark all read</Button>
        </Group>
        {items.length > 0 && (
          <Group gap={6} px="md" pb="sm">
            {filter(!onlyUnread, 'All', () => setOnlyUnread(false))}
            {filter(onlyUnread, unread > 0 ? `Unread · ${unread}` : 'Unread', () => setOnlyUnread(true))}
          </Group>
        )}
        <Divider />
        {sections.length === 0 ? (
          <Stack align="center" gap={6} py="xl" px="md">
            <ThemeIcon size={48} radius="xl" variant="light" color="cyan"><IconCheck size={26} /></ThemeIcon>
            <Text fw={600}>{onlyUnread ? 'No unread notices' : "You're all caught up"}</Text>
            <Text size="xs" c="dimmed" ta="center">Rota updates, swaps and leave reminders show up here.</Text>
          </Stack>
        ) : (
          <ScrollArea.Autosize mah={480}>
            <Stack gap="sm" py="sm">
              {sections.map(s => (
                <Box key={s.title}>
                  <Group gap={6} px="md" pb={6}>
                    <Text size="sm" fw={700}>{s.title}</Text>
                    <Badge size="sm" variant="light" color="cyan" radius="xl">{s.rows.length}</Badge>
                  </Group>
                  <Box mx="sm" style={{ border: '1px solid var(--grid-line)', borderRadius: 12, overflow: 'hidden', background: '#fff' }}>
                    {s.rows.map((r, i) => {
                      const isOpen = expanded.has(r.n.id)
                      return (
                        <Box key={r.n.id}>
                          {i > 0 && <Divider color="var(--grid-line)" />}
                          {line(r.n)}
                          {r.earlier.length > 0 && (
                            <>
                              <UnstyledButton w="100%" px="md" py={6} aria-expanded={isOpen}
                                style={{ background: 'var(--app-bg)', display: 'flex', alignItems: 'center', gap: 4, color: 'var(--brand)' }}
                                onClick={() => setExpanded(prev => { const next = new Set(prev); if (isOpen) next.delete(r.n.id); else next.add(r.n.id); return next })}>
                                <Text size="xs" fw={600} c="var(--brand)">
                                  {isOpen ? 'Hide earlier reminders' : `${r.earlier.length} earlier ${r.earlier.length === 1 ? 'reminder' : 'reminders'}`}
                                </Text>
                                {isOpen ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
                              </UnstyledButton>
                              {isOpen && r.earlier.map(e => line(e, true))}
                            </>
                          )}
                        </Box>
                      )
                    })}
                  </Box>
                </Box>
              ))}
            </Stack>
          </ScrollArea.Autosize>
        )}
      </Popover.Dropdown>
    </Popover>
  )
}
