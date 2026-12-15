import { ActionIcon, Anchor, Avatar, Badge, Box, Group, Paper, SimpleGrid, Stack, Text, Title } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { IconArrowsExchange, IconCalendarUser, IconChevronRight, IconEye, IconPhone } from '@tabler/icons-react'
import { type ReactNode, useEffect, useState } from 'react'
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
const DUTIES: { duty: Duty; title: string; help: string; tone: Tone }[] = [
  { duty: 'Primary', title: 'First caller', help: 'ED, from the clinics', tone: 'primary' },
  { duty: 'Second', title: 'Second caller', help: 'Ward and OT, OMFS or PAEDS', tone: 'second' },
  { duty: 'Dsa', title: 'DSA on call', help: 'Helps the first caller', tone: 'dsa' },
]
/** Each rota's card header colour (styles.css .duty-head.*). */
type Tone = 'primary' | 'second' | 'dsa' | 'daycall' | 'specialist'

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

/** The time now, ticking over at each handover (08:00, 17:00) and at midnight, so Home switches without a reload. */
function useHandoverNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const next = new Date(now)
    const hour = now.getHours()
    next.setHours(hour < 8 ? 8 : hour < 17 ? 17 : 24, 0, 1, 0)
    const id = setTimeout(() => setNow(new Date()), next.getTime() - now.getTime())
    // A sleeping laptop or a background tab delays the timer: catch up when the page is looked at again.
    const wake = () => { if (Date.now() >= next.getTime()) setNow(new Date()) }
    document.addEventListener('visibilitychange', wake)
    return () => { clearTimeout(id); document.removeEventListener('visibilitychange', wake) }
  }, [now])
  return now
}

/** Home: who you are, what needs you, and who is on call right now on every rota. Mirrors the phone app's Home. */
export function HomePage() {
  const me = useMe().data!
  const now = useHandoverNow()
  const today = todayIso(now)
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
  // Second callers' day call, 08:00 to 17:00 on working days: today's pair, or after 17:00 tomorrow's.
  const dayCallOn = (date: IsoDate) => (['DayCallOmfs', 'DayCallPaeds'] as const).map(s => cell(date, 'Second', s)).filter((c): c is TimetableCell => !!c)
  const dayCall = (() => {
    const hour = now.getHours()
    const date = hour >= 17 ? addDays(today, 1) : today
    const cells = dayCallOn(date)
    const when = date === today ? 'today' : 'tomorrow'
    const day = days.get(date)
    return {
      cells,
      live: hour >= 8 && hour < 17 && cells.length > 0,
      hours: hour >= 8 && hour < 17 ? 'Until 17:00' : `08:00–17:00 ${when}`,
      none: cells.length || !day ? null : `No day call ${when}${day.holidayName ? ` (${day.holidayName})` : day.isWeekendHoliday ? ' (weekend)' : ''}`,
    }
  })()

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
            {!waiting.length && !leave && !review && (
              <Paper className="panel" p="md" h="100%">
                <Text size="sm" fw={600}>Nothing waiting for you</Text>
                <Text size="xs" c="var(--text-2)">Swap requests, open leave and rotas in review show here.</Text>
              </Paper>
            )}
          </Stack>
        </SimpleGrid>
      )}

      <div>
        <Group justify="space-between" mb="xs">
          <Title order={4} fw={500}>Who's on call</Title>
          <Anchor component={Link} to="/timetable" size="sm">Full timetable</Anchor>
        </Group>
        <Stack gap="md">
          <SimpleGrid cols={{ base: 1, sm: 3 }}>
            {DUTIES.map(d => {
              const current = cell(cover.date, d.duty)
              const after = cover.next && cell(cover.next.date, d.duty)
              return (
                <DutyCard key={d.duty} tone={d.tone} title={d.title} help={d.help} hours={cover.hours} live={cover.live}
                  loading={timetables.isLoading}
                  empty={published.has(d.duty) ? 'No one assigned' : 'No published rota this month'}
                  people={current ? [{ cell: current }] : []}
                  next={after ? `${after.name ?? 'No one assigned'}, ${cover.next!.hours.toLowerCase()}` : null} me={me} />
              )
            })}
          </SimpleGrid>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <DutyCard tone="daycall" title="Day call" help="Second caller, OMFS and PAEDS" hours={null} live={dayCall.live}
              loading={timetables.isLoading} me={me}
              empty={dayCall.none ?? (published.has('Second') ? 'No one assigned' : 'No published rota this month')}
              people={dayCall.cells.map(c => ({ cell: c, label: SLOT_SHORT[c.slot] }))} next={null} />
            <DutyCard tone="specialist" title="Specialist on call" help="OMFS and PAEDS" hours={null} live
              loading={timetables.isLoading} me={me}
              empty={published.has('Specialist') ? 'No one assigned' : 'No published rota this month'}
              people={specialists.map(c => ({ cell: c, label: SLOT_SHORT[c.slot] }))} next={null} />
          </SimpleGrid>
        </Stack>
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
        <Avatar size={56} radius="xl" aria-hidden styles={{ placeholder: { background: '#99f6e4', color: 'var(--brand-dark)', fontSize: 20, fontWeight: 600 } }}>{initials(name)}</Avatar>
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

/** One rota's card: who is on now (one or two people), the hours, and who takes over. */
function DutyCard({ tone, title, help, hours, live, loading, empty, people, next, me }: {
  tone: Tone; title: string; help: string; hours: string | null; live: boolean; loading: boolean; empty: string
  people: { cell: TimetableCell; label?: string }[]; next: string | null; me: Me
}) {
  return (
    <Paper className="panel duty-card">
      <Group className={`duty-head ${tone}`} justify="space-between" align="center" wrap="nowrap" gap="xs" px="md" py="sm">
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={600} c="inherit">{title}</Text>
          <Text size="xs" c="inherit" opacity={0.8} truncate>{help}</Text>
        </div>
        {hours && people.length > 0 && (
          <Badge size="sm" variant="white" color="dark" tt="none" fw={500} style={{ flexShrink: 0 }}>
            {live && <span className="live-dot" />}{hours}
          </Badge>
        )}
      </Group>
      <Stack gap={6} px="md" pt="sm" pb={next ? 0 : 'md'}>
        {loading ? <Text size="sm" c="dimmed">Loading…</Text>
          : people.length ? people.map(p => <Person key={p.cell.slot} cell={p.cell} me={me} label={p.label} small={people.length > 1} />)
          : <Text size="sm" c="dimmed">{empty}</Text>}
      </Stack>
      {next && (
        <Group gap={6} mt="sm" mx="md" py="xs" style={{ borderTop: '1px solid var(--line)' }} wrap="nowrap">
          <Badge size="xs" variant="light" color="gray">Next</Badge>
          <Text size="xs" c="var(--text-2)" truncate>{next}</Text>
        </Group>
      )}
    </Paper>
  )
}

function Person({ cell, me, label, small }: { cell: TimetableCell; me: Me; label?: string; small?: boolean }) {
  const you = cell.personId === me.personId
  const name = cell.name ?? 'No one assigned'
  return (
    <Group gap="sm" wrap="nowrap">
      <Avatar size={small ? 32 : 40} radius="xl" color={you ? 'cyan' : 'gray'} variant={you ? 'filled' : 'light'}>{cell.name ? initials(cell.name) : '?'}</Avatar>
      <div style={{ flex: 1, minWidth: 0 }}>
        {label && <Text size="xs" c="var(--text-3)" fw={600} lh={1.2}>{label}</Text>}
        {/* Long names wrap to two lines, then cut off; the full name shows on hover. */}
        <Text size={small ? 'sm' : 'md'} fw={600} c={you ? 'var(--shift-text)' : 'var(--ink)'} lineClamp={2} lh={1.3} title={you ? undefined : name}
          style={{ overflowWrap: 'anywhere' }}>{you ? 'You' : name}</Text>
        {cell.inReview && <Badge size="xs" variant="light" color="yellow" title="This rota is in review and can still change with swaps">In review</Badge>}
      </div>
      {cell.phone && !you && (
        <ActionIcon component="a" href={`tel:${cell.phone.replace(/\s+/g, '')}`} variant="light" radius="xl" size="lg"
          aria-label={`Call ${cell.name}, ${cell.phone}`} title={cell.phone}>
          <IconPhone size={16} />
        </ActionIcon>
      )}
    </Group>
  )
}

function Action({ to, icon, color, title, text }: { to: string; icon: ReactNode; color: string; title: string; text: string }) {
  return (
    <Paper component={Link} to={to} className="panel" p="sm" style={{ textDecoration: 'none', color: 'inherit' }}>
      <Group wrap="nowrap">
        <Box c={color === 'orange' ? 'var(--peak-text)' : 'var(--brand)'} style={{ display: 'flex' }}>{icon}</Box>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text size="sm" fw={600}>{title}</Text>
          <Text size="xs" c="var(--text-2)">{text}</Text>
        </div>
        <IconChevronRight size={16} color="var(--text-3)" />
      </Group>
    </Paper>
  )
}
