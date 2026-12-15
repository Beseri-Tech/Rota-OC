import { Anchor, Badge, Button, Group, Paper, SimpleGrid, Stack, Text, ThemeIcon, Title } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { IconArrowsExchange, IconCalendarUser, IconChevronRight, IconEye, IconPhone, IconPlus } from '@tabler/icons-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { api, type Duty, type IsoDate, type Me, type ShiftSlot, type TimetableCell, type TimetableDay } from '../api'
import { useMe } from '../auth'
import { addDays, diffDays, formatLong, formatWeekday, todayIso } from '../dates'
import { DEPARTMENT_LABEL, DUTY_LABEL, isDayCall, SLOT_LABEL, SLOT_SHORT } from '../lib'

const greeting = (hour: number) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')
const inDays = (n: number) => (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`)
const initials = (name: string) => name.replace(/^dr\.?\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('')
const ROLE_LABEL: Record<Me['role'], string> = { Officer: 'On call', Admin: 'Admin', Supervisor: 'Supervisor', Master: 'Master' }

/** The on-call rotas shown on Home, in the order of the hierarchy: who the ED calls first, then who helps (specialists have their own card). */
const DUTIES: { duty: Duty; title: string; help: string }[] = [
  { duty: 'Primary', title: 'First caller', help: 'ED, from the clinics' },
  { duty: 'Second', title: 'Second caller', help: 'Ward and OT, OMFS or Paeds' },
  { duty: 'Dsa', title: 'DSA on call', help: 'Helps the first caller' },
]

/**
 * Who covers now, as on the phone app's Home: on-call runs 17:00 to 08:00 on working days and 08:00 to 08:00 on weekends and
 * public holidays, so before 08:00 it is still yesterday's, and on a working day before 17:00 today's hasn't started.
 */
function coverage(now: Date, today: IsoDate, dayOf: (d: IsoDate) => TimetableDay | undefined) {
  const hour = now.getHours()
  if (hour < 8) return { date: addDays(today, -1), live: true, hours: 'Until 08:00', next: { date: today, hours: `From ${dayOf(today)?.isWeekendHoliday ? '08:00' : '17:00'} today` } }
  const start = dayOf(today)?.isWeekendHoliday ? 8 : 17
  const tomorrow = addDays(today, 1)
  return hour >= start
    ? { date: today, live: true, hours: 'Until 08:00 tomorrow', next: { date: tomorrow, hours: `From ${dayOf(tomorrow)?.isWeekendHoliday ? '08:00' : '17:00'} tomorrow` } }
    : { date: today, live: false, hours: `From ${start}:00 today`, next: null }
}

/** Home: who you are, what needs you, and who is on call right now on every rota. Mirrors the phone app's Home. */
export function HomePage() {
  const me = useMe().data!
  // ponytail: the time when Home opened; a ticking clock if the 08:00/17:00 handovers should switch live.
  const [now] = useState(() => new Date())
  const today = todayIso()
  // The month of yesterday and tomorrow too, for the 1st and the last day of a month.
  const months = [...new Set([addDays(today, -1), today, addDays(today, 1)].map(d => d.slice(0, 7)))]
  const timetables = useQuery({
    queryKey: ['timetable', ...months],
    queryFn: () => Promise.all(months.map(m => api.timetable(m))),
  })
  const shifts = useQuery({ queryKey: ['shifts', me.personId], queryFn: () => api.shifts(me.personId!), enabled: !!me.personId })
  const periods = useQuery({ queryKey: ['periods'], queryFn: () => api.periods(), enabled: !!me.personId })
  const swaps = useQuery({ queryKey: ['swaps'], queryFn: api.swaps, enabled: !!me.personId })

  const days = new Map((timetables.data ?? []).flatMap(t => t.days).map(d => [d.date, d]))
  const published = new Set((timetables.data ?? []).flatMap(t => t.duties).filter(d => d.periods.length > 0).map(d => d.duty))
  const cover = coverage(now, today, d => days.get(d))
  const cell = (date: IsoDate, duty: Duty, slot: ShiftSlot = 'OnCall') => days.get(date)?.cells.find(c => c.duty === duty && c.slot === slot)
  // Second callers' day call, 08:00 to 17:00 on a working day.
  const dayCallNow = now.getHours() >= 8 && now.getHours() < 17
    ? (['DayCallOmfs', 'DayCallPaeds'] as const).map(s => cell(today, 'Second', s)).filter((c): c is TimetableCell => !!c)
    : []

  // Specialists are on call around the clock: before 08:00 it is still yesterday's.
  const specialistDate = now.getHours() < 8 ? addDays(today, -1) : today
  const specialists = (['SpecialistOmfs', 'SpecialistPaeds'] as const).map(s => cell(specialistDate, 'Specialist', s)).filter((c): c is TimetableCell => !!c)

  const mine = [...(shifts.data ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const next = mine.find(s => s.date >= today)
  const thisMonth = mine.filter(s => s.date.startsWith(today.slice(0, 7)))
  const leave = (periods.data ?? []).filter(p => p.status === 'Open' && (!p.opensAt || new Date(p.opensAt) <= now)
    && (!p.leaveDeadline || p.leaveDeadline >= today)).sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
  const review = (periods.data ?? []).find(p => p.status === 'Review')
  const reviewMine = mine.filter(s => s.periodId === review?.id && s.date >= today)
  const waiting = (swaps.data ?? []).filter(s => s.status === 'Pending' && s.toPersonId === me.personId)
  const recordsCases = !!me.personId && me.duty !== 'Dsa'
  const firstName = (me.personName ?? '').split(/\s+/).find(w => !/^dr\.?$/i.test(w)) ?? ''

  return (
    <Stack gap="lg" maw={1100}>
      <div>
        <Text size="sm" c="var(--text-2)">{formatWeekday(today)}</Text>
        <Title order={2} fw={500} c="var(--ink)">{greeting(now.getHours())}{firstName ? `, ${firstName}` : ''}</Title>
      </div>

      <NameCard me={me} />

      {me.personId && (
        <SimpleGrid cols={{ base: 1, md: 2 }}>
          <Paper className="panel" p="md" bg="var(--brand-soft)">
            <Text size="sm" fw={600} c="var(--shift-text)">{next?.date === today ? "You're on call today" : 'Your next on call'}</Text>
            {next ? (
              <>
                <Title order={3} fw={600} c="var(--ink)" mt={4}>{formatLong(next.date)}</Title>
                <Group gap="xs" mt={6}>
                  <Badge variant="filled" color="cyan">{inDays(diffDays(today, next.date))}</Badge>
                  <Text size="sm" c="var(--text-2)">
                    {isDayCall(next.slot) ? `${SLOT_LABEL[next.slot]}, 8am–5pm` : next.slot !== 'OnCall' ? SLOT_LABEL[next.slot] : next.holidayName ?? (next.isWeekendHoliday ? 'Weekend shift' : 'Weekday shift')}
                    {next.inReview ? ', provisional' : ''}
                  </Text>
                </Group>
              </>
            ) : <Text mt={4} c="var(--text-2)">No upcoming shift. <Anchor component={Link} to="/rota">View the rota</Anchor></Text>}
          </Paper>
          <Stack gap="sm">
            {recordsCases && (
              <Button component={Link} to="/cases/new" size="md" leftSection={<IconPlus size={18} />}
                variant={cover.live && cell(cover.date, me.duty!)?.personId === me.personId ? 'filled' : 'light'}>
                Record a case
              </Button>
            )}
            {waiting.length > 0 && (
              <Action to="/my-oncall" icon={<IconArrowsExchange size={18} />} color="orange"
                title={`${waiting.length} swap ${waiting.length === 1 ? 'request' : 'requests'} waiting for you`} text="Accept or decline in My on-call." />
            )}
            {leave && (
              <Action to="/my-leave" icon={<IconCalendarUser size={18} />} color="green" title={`Leave for ${leave.name} is open`}
                text={leave.leaveDeadline ? `Enter it by ${formatLong(leave.leaveDeadline)}.` : 'Enter it before the admin locks it.'} />
            )}
            {review && (
              <Action to="/my-oncall" icon={<IconEye size={18} />} color="yellow" title={`${review.name} is in review`}
                text={reviewMine.length ? `${reviewMine.length} ${reviewMine.length === 1 ? 'shift' : 'shifts'} for you, provisional${review.swapDeadline ? `: swaps until ${formatLong(review.swapDeadline)}` : ''}.` : 'No shifts for you.'} />
            )}
          </Stack>
        </SimpleGrid>
      )}

      <div>
        <Group justify="space-between" mb="xs">
          <Title order={4} fw={500}>{cover.live ? 'On call now' : 'On call tonight'}</Title>
          <Anchor component={Link} to="/timetable" size="sm">Timetable</Anchor>
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }}>
          {DUTIES.map(d => {
            const current = cell(cover.date, d.duty)
            const after = cover.next && cell(cover.next.date, d.duty)
            const empty = !published.has(d.duty)
            return (
              <Paper key={d.duty} className="panel" p="md">
                <Text size="sm" fw={600} c="var(--brand)">{d.title}</Text>
                <Text size="xs" c="var(--text-3)">{d.help}</Text>
                {d.duty === 'Second' && dayCallNow.length > 0 && (
                  <Stack gap={4} mt="sm" p="xs" bg="var(--surface)" style={{ borderRadius: 8 }}>
                    <Text size="xs" fw={600} c="var(--text-2)">Day call until 17:00</Text>
                    {dayCallNow.map(c => <Person key={c.slot} cell={c} me={me} label={SLOT_SHORT[c.slot]} small />)}
                  </Stack>
                )}
                <Stack gap={4} mt="sm">
                  {timetables.isLoading ? <Text size="sm" c="dimmed">Loading…</Text>
                    : current ? <Person cell={current} me={me} />
                    : <Text size="sm" c="dimmed">{empty ? 'No published rota this month' : 'No one assigned'}</Text>}
                  {current && <Text size="xs" c="var(--text-2)">{cover.live && <span className="live-dot" />}{cover.hours}</Text>}
                </Stack>
                {after && (
                  <Group gap={6} mt="sm" pt="xs" style={{ borderTop: '1px solid var(--line)' }} wrap="nowrap">
                    <Badge size="xs" variant="light" color="gray">Next</Badge>
                    <Text size="xs" c="var(--text-2)" truncate>{after.name ?? 'No one assigned'}, {cover.next!.hours.toLowerCase()}</Text>
                  </Group>
                )}
              </Paper>
            )
          })}
          <Paper className="panel" p="md">
            <Text size="sm" fw={600} c="var(--brand)">Specialist on call</Text>
            <Text size="xs" c="var(--text-3)">OMFS and Paeds, until 08:00</Text>
            <Stack gap={4} mt="sm">
              {timetables.isLoading ? <Text size="sm" c="dimmed">Loading…</Text>
                : specialists.length ? specialists.map(c => <Person key={c.slot} cell={c} me={me} label={SLOT_SHORT[c.slot]} small />)
                : <Text size="sm" c="dimmed">{published.has('Specialist') ? 'No one assigned' : 'No published rota this month'}</Text>}
            </Stack>
          </Paper>
        </SimpleGrid>
      </div>

      {thisMonth.length > 0 && (
        <Paper className="panel" p="md">
          <Title order={5} fw={500} mb="xs">My shifts this month</Title>
          <Stack gap={0}>
            {thisMonth.map(s => (
              <Group key={s.date + s.slot} justify="space-between" py={6} style={{ borderTop: '1px solid var(--line)', opacity: s.date < today ? 0.5 : 1 }}>
                <Text size="sm" fw={500}>{formatWeekday(s.date)}</Text>
                <Text size="sm" c="var(--text-2)">
                  {s.slot !== 'OnCall' ? SLOT_LABEL[s.slot] : s.holidayName ?? (s.isWeekendHoliday ? 'Weekend on call' : 'Weekday on call')}
                  {' · '}{s.date < today ? 'done' : inDays(diffDays(today, s.date)).toLowerCase()}
                </Text>
              </Group>
            ))}
          </Stack>
        </Paper>
      )}
    </Stack>
  )
}

/** Who is signed in: name, position, rota and hospital, like the name card in the phone app. */
function NameCard({ me }: { me: Me }) {
  const name = me.personName ?? me.email
  const tags = [
    ROLE_LABEL[me.role],
    me.duty && (DUTY_LABEL[me.duty] + (me.card?.department ? ` ${DEPARTMENT_LABEL[me.card.department]}` : '')),
    me.facility?.name,
    me.card?.clinicName,
  ].filter((t): t is string => !!t)
  const position = [me.card?.position, me.card?.grade && `Gred ${me.card.grade}`].filter(Boolean).join(', ')
  return (
    <Paper p="lg" radius="lg" style={{ background: 'linear-gradient(120deg, var(--brand-dark), var(--brand))', color: 'white', border: 0 }}>
      <Group wrap="nowrap" align="flex-start">
        <ThemeIcon size={56} radius="xl" color="#99f6e4" c="var(--brand-dark)" fz={20} fw={700} aria-hidden>{initials(name)}</ThemeIcon>
        <div style={{ minWidth: 0 }}>
          <Text fz={20} fw={600} lh={1.25}>{name}</Text>
          {position && <Text size="sm" opacity={0.9}>{position}</Text>}
          <Text size="sm" opacity={0.75}>{me.email}{me.card?.phone ? ` · ${me.card.phone}` : ''}</Text>
          <Group gap={6} mt="xs">
            {tags.map(t => <Badge key={t} variant="white" color="dark" radius="sm" tt="none" fw={500} style={{ background: 'rgba(255,255,255,0.18)', color: 'white' }}>{t}</Badge>)}
          </Group>
        </div>
      </Group>
    </Paper>
  )
}

function Person({ cell, me, label, small }: { cell: TimetableCell; me: Me; label?: string; small?: boolean }) {
  const you = cell.personId === me.personId
  return (
    <Group gap={6} justify="space-between" wrap="nowrap">
      <Text size={small ? 'sm' : 'lg'} fw={600} c={you ? 'var(--shift-text)' : 'var(--ink)'} truncate>
        {label && <Text span size="xs" c="var(--text-3)" fw={500} mr={6}>{label}</Text>}
        {you ? 'You' : cell.name ?? 'No one assigned'}
      </Text>
      {cell.phone && !you && (
        <Anchor href={`tel:${cell.phone.replace(/\s+/g, '')}`} size="xs" aria-label={`Call ${cell.name}`}>
          <Group gap={2} wrap="nowrap"><IconPhone size={14} />{cell.phone}</Group>
        </Anchor>
      )}
    </Group>
  )
}

function Action({ to, icon, color, title, text }: { to: string; icon: ReactNode; color: string; title: string; text: string }) {
  return (
    <Paper component={Link} to={to} className="panel" p="sm" style={{ textDecoration: 'none', color: 'inherit' }}>
      <Group wrap="nowrap">
        <ThemeIcon variant="light" color={color} size={36} radius="md">{icon}</ThemeIcon>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text size="sm" fw={600}>{title}</Text>
          <Text size="xs" c="var(--text-2)">{text}</Text>
        </div>
        <IconChevronRight size={16} color="var(--text-3)" />
      </Group>
    </Paper>
  )
}
