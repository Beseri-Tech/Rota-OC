import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { type ReactNode, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { queryClient } from '@/api/cache'
import { useMe, usePeriods, useRota, useShifts } from '@/api/queries'
import type { Period, ShiftSlot } from '@/api/types'
import { ActionCard, Avatar, Card, Empty, ErrorState, Freshness, Icon, type IconName, Logo, styles as ui } from '@/components/ui'
import { askForPush, declinePush, pushState } from '@/push'
import { CARD_SHADOW, OtherRotas, useRotaTone } from '@/screens/home-oncall'
import { SwapCard, useWaitingSwaps } from '@/screens/swaps/home-card'
import { SmallButton } from '@/screens/swaps/confirm-sheet'
import { radius, space, type Theme, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'
import { leavePhase } from '@/utils/leave-phase'
import { nextOnCall, onCallNow, useHandoverTick } from '@/utils/on-call-now'
import { usePullRefresh } from '@/utils/pull-refresh'

/** A leave deadline this close turns amber (design review: amber only when it needs attention soon). */
const SOON_DAYS = 3
const MINT = '#99f6e4'

const greeting = (hour: number) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')
const daysUntil = (iso: string) => differenceInCalendarDays(parseISO(iso), new Date())
const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`)
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const SLOT_TEXT: Partial<Record<ShiftSlot, string>> = {
  DayCallOmfs: 'Day call OMFS, 8am–5pm', DayCallPaeds: 'Day call PAEDS, 8am–5pm', SpecialistOmfs: 'Specialist OMFS', SpecialistPaeds: 'Specialist PAEDS',
}

export function Home() {
  const t = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const me = useMe()
  const shifts = useShifts(me.data?.personId)
  const periods = usePeriods()
  const push = pushState.useValue()
  const now = useHandoverTick()   // re-renders Home (and the other rotas' tiles) at 08:00 and 17:00
  const today = todayIso()
  const month = today.slice(0, 7)

  // The user's own rota's periods (an admin running several sees only their own here; the other rotas come from the timetable).
  const own = me.data?.duty ?? 'Primary'
  const tone = useRotaTone(own, undefined, true)
  const mine = (periods.data ?? []).filter(p => (p.duty ?? 'Primary') === own)
  // Who's covering right now (before 08:00 that is yesterday's officer), from the rota of the period holding each day.
  const yesterday = format(addDays(parseISO(today), -1), 'yyyy-MM-dd')
  const tomorrow = format(addDays(parseISO(today), 1), 'yyyy-MM-dd')
  const periodOf = (date: string) => mine.find(p => p.startDate <= date && date <= p.endDate)
  const visible = (p: Period | undefined) => p?.status === 'Published' || p?.status === 'Review'
  const todayPeriod = periodOf(today)
  const yesterdayPeriod = periodOf(yesterday)
  const todayRota = useRota(visible(todayPeriod) ? todayPeriod!.id : undefined)
  const yesterdayRota = useRota(visible(yesterdayPeriod) && yesterdayPeriod!.id !== todayPeriod?.id ? yesterdayPeriod!.id : undefined)
  const tomorrowPeriod = periodOf(tomorrow)
  const tomorrowRota = useRota(visible(tomorrowPeriod) && tomorrowPeriod!.id !== todayPeriod?.id ? tomorrowPeriod!.id : undefined)
  const dayOf = (date: string) => [todayRota.data, yesterdayRota.data, tomorrowRota.data].flatMap(r => r?.days ?? []).find(d => d.date === date)
  // ponytail: worked out on render (focus, refresh, data change), not on a timer; a ticking clock if 08:00/17:00 handovers matter live.
  const cover = onCallNow(now, today, yesterday, dayOf)
  const coverPeriod = periodOf(cover.date)
  const after = nextOnCall(cover, today, tomorrow, dayOf)
  const myId = me.data?.personId

  const all = [...(shifts.data ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const next = all.find(s => s.date >= today)
  const thisMonth = all.filter(s => s.date.startsWith(month))
  // The period whose leave entry is coming, open or closed: it stays on Home until its rota goes to review.
  const leavePeriod = mine
    .filter(p => p.status === 'Open' || p.status === 'Locked')
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
  // A rota in review: my provisional dates in it, so they can be checked (and swapped) before it is published.
  const review = mine.filter(p => p.status === 'Review').sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
  const reviewMine = all.filter(s => s.periodId === review?.id && s.date >= today)
  const [showAllReview, setShowAllReview] = useState(false)
  // Cards waiting for my reply go first, under the main card, in one labelled group.
  const swapsWaiting = useWaitingSwaps().length > 0
  const leaveOpen = !!leavePeriod && leavePhase(leavePeriod, now, today) === 'open'
  const firstName = (me.data?.personName ?? '').split(/\s+/).find(w => !/^dr\.?$/i.test(w)) ?? ''

  // Everything Home shows, the swap and leave cards included: refetch all queries on screen.
  const { refreshing, onRefresh: refresh } = usePullRefresh(() => queryClient.refetchQueries({ type: 'active' }))
  const failed = !shifts.data && (me.error ?? shifts.error)
  const loading = !shifts.data && (me.isLoading || shifts.isLoading)
  const toRota = () => router.navigate('/(tabs)/(rota)')

  // The coverage as words: a name, "You", or why there is none.
  const coverMe = !!myId && cover.day?.personId === myId
  const nameOf = (d: typeof cover.day) => (d?.personId && d.personId === myId ? 'You' : d?.personName ?? 'No one assigned')
  const openDay = (date: string) => router.push({ pathname: '/day/[date]', params: { date, periodId: periodOf(date)!.id } })
  const coverName = coverMe ? 'You'
    : cover.day?.personName ?? (cover.day ? 'No one assigned' : coverPeriod && !visible(coverPeriod) ? "The rota isn't published yet" : 'No rota covers this day')

  return (
    <View style={{ flex: 1, backgroundColor: t.appBg }}>
    <Skyline t={t} />
    <ScrollView
      style={{ backgroundColor: 'transparent' }}
      contentContainerStyle={[styles.page, { paddingTop: insets.top + space.md }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.brand} progressViewOffset={insets.top} />}>
      <View style={styles.header}>
        <View style={{ flex: 1, gap: space.xs }}>
          <Text style={[ui.meta, { color: t.text2 }]}>{format(now, 'EEEE, d MMMM')}</Text>
          <Text style={[styles.greeting, { color: t.ink }]}>{greeting(now.getHours())}{firstName ? `, ${firstName}` : ''}</Text>
        </View>
        <View style={[styles.logoFrame, { backgroundColor: t.card, borderColor: t.line }]}>
          <Logo size={28} />
        </View>
      </View>

      {push.status === 'undetermined' && !push.declined ? (
        <ActionCard label="Notifications" icon={{ ios: 'bell', md: 'notifications' }} tone="setting">
          <View style={{ gap: 2 }}>
            <Text style={[ui.body, { color: t.ink, fontWeight: '700' }]}>Turn on notifications?</Text>
            <Text style={[ui.meta, { color: t.text2 }]}>Get alerts for published rotas, swap requests and leave updates.</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><SmallButton title="Not now" onPress={declinePush} /></View>
            <View style={{ flex: 1 }}><SmallButton title="Allow" primary onPress={() => void askForPush()} /></View>
          </View>
        </ActionCard>
      ) : null}

      {failed ? (
        <ErrorState message={failed.message} onRetry={refresh} />
      ) : loading ? (
        <Text style={[ui.meta, { color: t.text2 }]}>Loading...</Text>
      ) : me.data && !me.data.personId ? (
        <Empty title="No on-call shifts" hint="This account is not an officer on the rota." />
      ) : (
        <>
          {/* The main card is always about you: your next shift, or that there is none. */}
          <HeroCard t={t} label={next?.date === today ? "You're on call today" : 'Next on call'} date={next?.date ?? today}>
            {next ? (
              <>
                <Text style={[styles.heroDate, { color: t.onHero }]}>{format(parseISO(next.date), 'EEE, d MMM')}</Text>
                {/* Countdown as a pill, the shift type as quieter text beside it. */}
                <View style={styles.heroMeta}>
                  <View style={styles.countdown}>
                    <Text style={[ui.meta, { color: t.onHero, fontWeight: '600' }]}>{capitalise(inDays(daysUntil(next.date)))}</Text>
                  </View>
                  <Text style={[ui.meta, { color: t.onHero, opacity: 0.8 }]}>
                    {(next.slot && SLOT_TEXT[next.slot]) ?? next.holidayName ?? (next.isWeekendHoliday ? 'Weekend shift' : 'Weekday shift')}
                    {next.inReview ? ' · provisional' : ''}
                  </Text>
                </View>
              </>
            ) : (
              <>
                <Text style={[styles.heroName, { color: t.onHero }]}>No upcoming shift</Text>
                <Pressable onPress={toRota} accessibilityRole="link" hitSlop={8} style={{ alignSelf: 'flex-start', marginTop: space.xs }}>
                  <Text style={[ui.body, { color: MINT, fontWeight: '600' }]}>View rota →</Text>
                </Pressable>
              </>
            )}
          </HeroCard>

          {swapsWaiting || leaveOpen ? (
            <Section title="Needs your action" accent>
              <SwapCard />
              {leaveOpen ? <LeaveCard period={leavePeriod} /> : null}
            </Section>
          ) : null}

          {/* Quick entry for a patient seen on call: solid teal while you are the one on call. */}
          {myId ? <RecordCase t={t} live={coverMe && cover.status === 'now'} onPress={() => router.push('/(tabs)/(more)/cases/new')} /> : null}

          {/* Who's covering right now (or from 17:00 on a working day): the officer to call. */}
          <Section title={cover.status === 'now' ? 'On call now' : 'On call tonight'}>
            {/* Tinted in the user's own rota's colour, like the other rotas' cards under it. */}
            <View style={[styles.coverCard, { backgroundColor: tone.bg, borderColor: tone.line, boxShadow: CARD_SHADOW }]}>
              <Text style={[styles.coverTitle, { color: tone.fg }]} accessibilityRole="header">{tone.title}</Text>
              {/* Zone 1: the officer on call. The name gets the full width (two lines); status and Call sit below it. */}
              <Pressable
                onPress={cover.day?.personName ? () => openDay(cover.date) : toRota}
                accessibilityRole="button"
                accessibilityHint={cover.day?.personName ? 'Shows the officer, with call and WhatsApp' : 'Opens the rota'}
                style={({ pressed }) => [styles.coverRow, pressed && { backgroundColor: tone.press }]}>
                {cover.day?.personName ? (
                  <Avatar name={cover.day.personName} mine={coverMe} size={42} tone={tone.avatar} />
                ) : (
                  <View style={[styles.noAvatar, { backgroundColor: tone.avatar.bg }]}>
                    <Icon name={{ ios: 'person', md: 'person' }} color={t.text2} size={20} />
                  </View>
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.coverName, { color: t.ink }]} numberOfLines={2}>{coverName}</Text>
                  {cover.day ? (
                    <View style={[styles.hoursRow, styles.coverStatus]}>
                      {cover.status === 'now' ? <View style={[styles.liveDot, { backgroundColor: t.okText }]} /> : null}
                      <Text style={[styles.metaText, { color: t.text2 }]}>{cover.hours}</Text>
                    </View>
                  ) : null}
                </View>
                <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />
              </Pressable>

              {/* Zone 2: who takes over, quieter, on a tinted strip. */}
              {after?.day ? (
                <Pressable
                  onPress={after.day.personName ? () => openDay(after.date) : toRota}
                  accessibilityRole="button"
                  accessibilityLabel={`Next on call: ${nameOf(after.day)}, ${after.hours}`}
                  accessibilityHint="Shows the officer, with call and WhatsApp"
                  style={({ pressed }) => [styles.nextRow, { borderTopColor: tone.line }, pressed && { backgroundColor: tone.press }]}>
                  {after.day.personName ? <Avatar name={after.day.personName} size={30} mine={after.day.personId === myId} tone={tone.avatar} /> : <View style={{ width: 30 }} />}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={styles.nextMeta}>
                      <View style={[styles.nextBadge, { backgroundColor: tone.line }]}>
                        <Text style={[styles.nextBadgeText, { color: tone.fg }]}>NEXT</Text>
                      </View>
                      <Text style={[styles.metaSmall, { color: tone.fg }]}>{after.hours}</Text>
                    </View>
                    <Text style={[styles.nextName, { color: t.ink }]} numberOfLines={2}>{nameOf(after.day)}</Text>
                  </View>
                  <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} />
                </Pressable>
              ) : null}
            </View>
            {/* The other rotas (second caller, DSA, specialist), in the same card: each opens the same day sheet. */}
            <OtherRotas own={own} myId={myId ?? null} />
            <Pressable onPress={() => router.push('/(tabs)/(rota)/timetable')} accessibilityRole="link" hitSlop={8} style={{ alignSelf: 'flex-end', paddingVertical: space.xs }}>
              <Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>Full timetable →</Text>
            </Pressable>
          </Section>

          {review ? (
            <Section title="Rota in review">
            <Pressable
              onPress={() => router.navigate({ pathname: '/(tabs)/(rota)', params: { period: review.id } })}
              accessibilityRole="button"
              style={({ pressed }) => [styles.reviewCard, { backgroundColor: pressed ? t.surface : t.card, borderColor: t.line }]}>
              <View style={[styles.reviewIcon, { backgroundColor: t.warnBg }]}>
                <Icon name={{ ios: 'eye', md: 'visibility' }} color={t.warnText} size={20} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.reviewHead}>
                  <Text style={[styles.metaText, { color: t.text2 }]}>{review.name}</Text>
                  <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={16} />
                </View>
                <Text style={[styles.reviewTitle, { color: t.ink }]}>
                  {reviewMine.length ? `${reviewMine.length} ${reviewMine.length === 1 ? 'shift' : 'shifts'} assigned` : 'No shifts for you'}
                </Text>
                {reviewMine.length ? (
                  <View style={styles.chips}>
                    {(showAllReview ? reviewMine : reviewMine.slice(0, 2)).map(s => (
                      <View key={s.date} style={[styles.chip, { backgroundColor: t.surface }]}>
                        <Text style={[styles.chipText, { color: t.ink }]}>{format(parseISO(s.date), 'EEE d MMM')}</Text>
                      </View>
                    ))}
                    {reviewMine.length > 2 ? (
                      <Pressable
                        onPress={() => setShowAllReview(v => !v)}
                        accessibilityRole="button"
                        accessibilityLabel={showAllReview ? 'Show fewer dates' : `Show ${reviewMine.length - 2} more dates`}
                        hitSlop={6}
                        style={[styles.chip, { backgroundColor: t.brandSoft }]}>
                        <Text style={[styles.chipText, { color: t.brand, fontWeight: '600' }]}>
                          {showAllReview ? 'Show less' : `+${reviewMine.length - 2} more`}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
                <View style={[styles.hoursRow, { marginTop: 10 }]}>
                  <View style={[styles.liveDot, { backgroundColor: t.warnText }]} />
                  <Text style={[styles.metaSmall, { color: t.text2 }]}>
                    {review.swapDeadline ? `Provisional · swaps until ${format(parseISO(review.swapDeadline), 'EEE d MMM')}` : 'Provisional until published'}
                  </Text>
                </View>
              </View>
            </Pressable>
            </Section>
          ) : null}

          {leavePeriod && !leaveOpen ? <Section title="Leave entry"><LeaveCard period={leavePeriod} /></Section> : null}

          {thisMonth.length > 0 ? (
            <Section title={`My shifts in ${format(now, 'MMMM')}`}>
              <Card style={{ paddingVertical: 0, gap: 0, borderWidth: StyleSheet.hairlineWidth, borderColor: t.line }}>
                {thisMonth.map((s, i) => (
                  <View key={s.date + (s.slot ?? '')} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line }, s.date < today && { opacity: 0.5 }]}>
                    <View style={[styles.dateTile, { backgroundColor: t.brandSoft }]}>
                      <Text style={{ fontSize: 11, color: t.brand }}>{format(parseISO(s.date), 'EEE')}</Text>
                      <Text style={{ fontSize: 16, fontWeight: '600', color: t.brand }}>{format(parseISO(s.date), 'd')}</Text>
                    </View>
                    <Text style={[ui.body, { flex: 1, color: t.ink }]}>
                      {(s.slot && SLOT_TEXT[s.slot]) ?? s.holidayName ?? (s.isWeekendHoliday ? 'Weekend on call' : 'Weekday on call')}
                    </Text>
                    <Text style={[ui.meta, { color: t.text2 }]}>{s.date < today ? 'done' : inDays(daysUntil(s.date))}</Text>
                  </View>
                ))}
              </Card>
            </Section>
          ) : null}
        </>
      )}
      {shifts.data ? <Freshness updatedAt={shifts.dataUpdatedAt} error={shifts.error ?? me.error} onRetry={refresh} /> : null}
    </ScrollView>
    </View>
  )
}

// Building widths (flex) and heights (dp), left to right; the hospital is the tall one with the cross.
const BUILDINGS: [number, number][] = [[8, 52], [6, 78], [10, 60], [7, 96], [16, 118], [9, 70], [6, 88], [11, 56], [8, 82], [7, 46], [12, 74]]
const HOSPITAL = 4

/**
 * A faint night skyline pinned to the bottom of Home, behind the cards, so the empty space feels intentional.
 * Drawn in the divider colour; decorative only.
 */
function Skyline({ t }: { t: Theme }) {
  return (
    <View pointerEvents="none" style={styles.skyline} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.skyMoon, { boxShadow: `-6px 4px 0px 0px ${t.line}` }]} />
      {[[40, 18, 3], [62, 42, 2], [28, 58, 2], [78, 30, 2]].map(([right, top, size], i) => (
        <View key={i} style={{ position: 'absolute', right: `${right}%`, top, width: size, height: size, borderRadius: size, backgroundColor: t.line }} />
      ))}
      <View style={styles.buildings}>
        {BUILDINGS.map(([flex, height], i) => (
          <View key={i} style={{ flex, height, backgroundColor: t.line, borderTopLeftRadius: 3, borderTopRightRadius: 3, alignItems: 'center' }}>
            {i === HOSPITAL ? (
              <View style={styles.cross}>
                <View style={[styles.crossBar, { width: 18, height: 6, backgroundColor: t.appBg }]} />
                <View style={[styles.crossBar, { width: 6, height: 18, backgroundColor: t.appBg }]} />
              </View>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  )
}

/** The deep teal main card: text on the left, the calendar-and-moon art on the right (it shrinks for long names). */
function RecordCase({ t, live, onPress }: { t: Theme; live: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Record a case"
      style={({ pressed }) => [styles.record, { backgroundColor: live ? t.brand : 'transparent', borderColor: t.brand, opacity: pressed ? 0.8 : 1 }]}>
      <Icon name={{ ios: 'plus', md: 'add' }} color={live ? t.onBrand : t.brand} size={20} />
      <Text style={[ui.body, { color: live ? t.onBrand : t.brand, fontWeight: '600' }]}>{live ? 'Record a case · on call now' : 'Record a case'}</Text>
    </Pressable>
  )
}

function HeroCard({ t, label, date, children }: { t: Theme; label: string; date: string; children: ReactNode }) {
  return (
    // Gentle light source: deep teal behind the text, brightening diagonally toward the artwork.
    <View style={[styles.hero, { backgroundColor: t.heroBg, experimental_backgroundImage: `linear-gradient(to top right, ${t.heroBg}, ${t.heroTo})` }]}>
      {/* A soft pool of light behind the artwork, cut off by the card's corner. */}
      <View style={styles.glow} />
      <View style={{ flex: 1, gap: space.xs }}>
        <Text style={[ui.meta, { color: MINT, fontWeight: '600' }]}>{label}</Text>
        {children}
      </View>
      <CalendarArt t={t} date={date} />
    </View>
  )
}

/**
 * A little desk calendar (two binding tabs like the logo, a second sheet behind, a soft shadow) with a solid
 * pale-mint crescent beside it, top right, not touching. Drawn back to front: moon, back sheet, page, tabs.
 */
function CalendarArt({ t, date }: { t: Theme; date: string }) {
  const d = parseISO(date)
  return (
    <View style={styles.art} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {/* Crescent = the offset shadow of an empty circle (outset shadows aren't drawn under their box), so no bite to colour-match. */}
      {/* The moon's dark side as a faint full disc, then the crescent (the offset shadow of an empty circle). */}
      <View style={styles.moonDisc} />
      <View style={styles.moon} />
      <View style={[styles.star, { top: 8, right: 44, width: 4, height: 4 }]} />
      <View style={[styles.star, { top: 38, right: 2, width: 3, height: 3 }]} />
      <View style={[styles.sheetBack, { backgroundColor: '#d5ecef' }]} />
      <View style={[styles.sheetFront, { backgroundColor: '#ffffff' }]}>
        <View style={[styles.pageTop, { backgroundColor: MINT }]}>
          <Text style={[styles.pageMonth, { color: '#0b5868' }]}>{format(d, 'MMM').toUpperCase()}</Text>
        </View>
        <Text style={[styles.pageDay, { color: '#0b5868' }]}>{format(d, 'd')}</Text>
      </View>
      <View style={[styles.tab, { left: CAL_LEFT + 14 }]} />
      <View style={[styles.tab, { left: CAL_LEFT + CAL - 14 - TAB_W }]} />
    </View>
  )
}

/** A labelled group under the main card: the label carries the hierarchy, the cards keep one shape. */
function Section({ title, accent = false, children }: { title: string; accent?: boolean; children: ReactNode }) {
  const t = useTheme()
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.sectionHead}>
        {accent ? <View style={[styles.sectionDot, { backgroundColor: t.urgent }]} /> : null}
        <Text style={[styles.sectionTitle, { color: accent ? t.warnText : t.text2 }, accent && { fontWeight: '700' }]} accessibilityRole="header">{title}</Text>
      </View>
      {children}
    </View>
  )
}

/** Leave entry for the coming period: yellow opening soon, green open (red in the last days), rose closed. */
function LeaveCard({ period }: { period: Period }) {
  const t = useTheme()
  const router = useRouter()
  const now = new Date()
  const phase = leavePhase(period, now, todayIso())
  const stacked = useWindowDimensions().fontScale > 1.2   // large text: the button goes full width under the line
  const deadline = period.leaveDeadline ? parseISO(period.leaveDeadline) : null
  const opensAt = period.opensAt ? new Date(period.opensAt) : null
  const left = period.leaveDeadline ? daysUntil(period.leaveDeadline) : null
  const toOpen = opensAt ? differenceInCalendarDays(opensAt, now) : null

  const tone = {
    soon: { bg: t.warnBg, fg: t.warnText, label: 'Opens soon', icon: { ios: 'clock', md: 'schedule' } },
    open: { bg: t.okBg, fg: t.okText, label: 'Open now', icon: { ios: 'calendar.badge.plus', md: 'edit_calendar' } },
    closed: { bg: t.leaveBg, fg: t.leaveText, label: 'Closed', icon: { ios: 'lock', md: 'lock' } },
  }[phase] as { bg: string; fg: string; label: string; icon: IconName }
  // Open, in the last days before the deadline: the counter turns red as a nudge.
  const urgent = phase === 'open' && left !== null && left <= SOON_DAYS

  // The counter: days until it opens, days left, or a lock once closed.
  const count = phase === 'soon' ? toOpen : phase === 'open' ? left : null
  const unit = phase === 'soon' ? (count === 1 ? 'day to go' : 'days to go') : count === 1 ? 'day left' : 'days left'

  const line = phase === 'soon'
    ? <>Opens <Text style={{ fontWeight: '600', color: t.ink }}>{opensAt ? format(opensAt, 'EEE, d MMM, HH:mm') : 'soon'}</Text></>
    : phase === 'open'
      ? deadline ? <>Closes <Text style={{ fontWeight: '600', color: t.ink }}>{format(deadline, 'EEE, d MMM')}</Text></> : 'No closing date set'
      : 'The rota is being prepared.'
  const button = phase === 'soon' ? 'Preview dates' : phase === 'open' ? 'Enter leave' : 'View submitted leave'

  // A plain card for every phase: the colour sits in the icon tile, the status pill and the counter's number.
  // Last days before the deadline: all of those and the button turn red.
  const c = urgent ? { bg: t.leaveBg, fg: t.error } : { bg: tone.bg, fg: tone.fg }
  const status = urgent ? 'Closing soon' : tone.label
  return (
    <View style={[styles.leave, { backgroundColor: t.card, borderColor: t.line }]}>
      <View style={styles.leaveHead}>
        <View style={[styles.leaveIcon, { backgroundColor: c.bg }]}>
          <Icon name={tone.icon} color={c.fg} size={22} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={[styles.status, { backgroundColor: c.bg }]}>
            <View style={[styles.statusDot, { backgroundColor: c.fg }]} />
            <Text style={[styles.statusText, { color: c.fg }]}>{status.toUpperCase()}</Text>
          </View>
          <Text style={[styles.leaveTitle, { color: t.ink }]}>{period.name}</Text>
          <Text style={[ui.meta, { color: t.text2 }]}>{line}</Text>
        </View>
        {phase === 'closed' || count === null ? null : (
          <View style={[styles.leftPill, { backgroundColor: t.appBg, borderColor: t.line }]}>
            <Text style={[styles.leftNum, { color: c.fg }]}>{count <= 0 ? 'Today' : count}</Text>
            {count <= 0 ? null : <Text style={[styles.leftUnit, { color: c.fg }]}>{unit}</Text>}
          </View>
        )}
      </View>

      <Pressable
        onPress={() => router.navigate({ pathname: '/(tabs)/(leave)', params: { period: period.id } })}
        accessibilityRole="button"
        accessibilityLabel={button}
        style={({ pressed }) => [
          styles.leaveButton,
          phase === 'open'
            ? { alignSelf: 'stretch', backgroundColor: urgent ? t.error : t.brand }
            : { alignSelf: stacked ? 'stretch' : 'flex-start', backgroundColor: t.card, borderWidth: 1, borderColor: t.line },
          { opacity: pressed ? 0.8 : 1 },
        ]}>
        <Text style={[ui.meta, { color: phase === 'open' ? t.onBrand : t.brand, fontWeight: phase === 'open' ? '700' : '600' }]}>{button}</Text>
      </Pressable>
    </View>
  )
}

// Desk calendar geometry.
// Calendar 64 dp, moved right; its bottom sits CAL_BOTTOM above the box so it centres beside the text.
const CAL = 64
const CAL_LEFT = 10
const CAL_BOTTOM = 4
const TAB_W = 6

const styles = StyleSheet.create({
  // Every card under the main one: same radius, border and padding, so the page reads as one system.
  secondary: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 76, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, paddingVertical: space.sm + 6, paddingHorizontal: space.md },
  // Handoff: two-zone on-call card, names up to two lines, nothing inline beside them.
  greeting: { fontSize: 24, fontWeight: '700', letterSpacing: -0.5, lineHeight: 30 },
  logoFrame: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 6px rgba(15, 23, 42, 0.05)' },
  sectionTitle: { fontSize: 14, fontWeight: '600' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionDot: { width: 8, height: 8, borderRadius: 4 },
  record: { minHeight: 48, borderRadius: radius.pill, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  coverCard: { borderRadius: 20, borderWidth: 1, overflow: 'hidden', boxShadow: '0 2px 10px -2px rgba(15, 23, 42, 0.04)' },
  coverRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  coverTitle: { fontSize: 13, fontWeight: '700', paddingHorizontal: 16, paddingTop: 14, marginBottom: -6 },
  coverName: { fontSize: 16, fontWeight: '700', lineHeight: 20 },
  coverStatus: { marginTop: 6 },
  metaText: { fontSize: 12.5, fontWeight: '500' },
  metaSmall: { fontSize: 11.5, fontWeight: '500' },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: 1 },
  nextMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 3 },
  nextBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  nextBadgeText: { fontSize: 9.5, fontWeight: '700', letterSpacing: 0.6 },
  nextName: { fontSize: 13.5, fontWeight: '600', lineHeight: 18 },
  reviewCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 16, borderRadius: 20, borderWidth: 1, boxShadow: '0 2px 10px -2px rgba(15, 23, 42, 0.04)' },
  reviewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reviewTitle: { fontSize: 16, fontWeight: '700', marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  chipText: { fontSize: 11.5, fontWeight: '500' },
  hoursRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  reviewIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  skyline: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 180, opacity: 0.28 },
  skyMoon: { position: 'absolute', right: '14%', top: 10, width: 22, height: 22, borderRadius: 11 },
  buildings: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  cross: { marginTop: 14, width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  crossBar: { position: 'absolute', borderRadius: 1.5 },
  page: { paddingHorizontal: space.page, paddingBottom: space.xl, gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.card, padding: space.page, overflow: 'hidden' },
  glow: { position: 'absolute', top: -70, right: -50, width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(255,255,255,0.07)' },
  heroMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, marginTop: 2 },
  countdown: { borderRadius: radius.pill, paddingHorizontal: space.sm + 2, paddingVertical: 3, backgroundColor: 'rgba(255,255,255,0.16)' },
  moonDisc: { position: 'absolute', top: 5, right: -1, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(153,246,228,0.18)' },
  star: { position: 'absolute', borderRadius: 2, backgroundColor: MINT, opacity: 0.7 },
  heroDate: { fontSize: 32, fontWeight: '700', letterSpacing: -0.5, marginVertical: 2 },
  heroName: { fontSize: 20, fontWeight: '600', lineHeight: 26 },
  // Fixed box: the page sits bottom-left, the moon top-right in its own corner, so they never overlap.
  art: { width: 104, height: 94 },
  // Clear of the calendar: the crescent spans x 63-91, the sheets end at 63.
  // Top-right corner, clear of the calendar: the crescent spans x 78-103; the calendar sheets end at x 77.
  moon: { position: 'absolute', top: 0, right: -8, width: 28, height: 28, borderRadius: 14, boxShadow: `-7px 5px 0px 0px ${MINT}` },
  sheetBack: { position: 'absolute', left: CAL_LEFT + 3, bottom: CAL_BOTTOM - 3, width: CAL, height: CAL, borderRadius: 12 },
  sheetFront: {
    position: 'absolute', left: CAL_LEFT, bottom: CAL_BOTTOM, width: CAL, height: CAL, borderRadius: 12, overflow: 'hidden', alignItems: 'center',
    boxShadow: '0px 4px 8px rgba(4, 40, 48, 0.35)',
  },
  tab: { position: 'absolute', bottom: CAL_BOTTOM + CAL - 6, width: TAB_W, height: 12, borderRadius: 3, backgroundColor: '#e6f7f5', boxShadow: '0px 1px 2px rgba(4, 40, 48, 0.3)' },
  pageTop: { alignSelf: 'stretch', paddingTop: 7, paddingBottom: 2, alignItems: 'center' },
  pageMonth: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  pageDay: { fontSize: 26, fontWeight: '700', marginTop: 1, fontVariant: ['tabular-nums'] },
  noAvatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  todayName: { fontSize: 17, fontWeight: '600', lineHeight: 22 },
  leave: { borderRadius: radius.card + 4, borderWidth: 1, padding: space.md, gap: 14 },
  status: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 2 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  leaveHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  leaveIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  leaveTitle: { fontSize: 17, fontWeight: '700', lineHeight: 22 },
  leftPill: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6, alignItems: 'center', minWidth: 66 },
  leftNum: { fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'], lineHeight: 22 },
  leftUnit: { fontSize: 10, fontWeight: '600' },
  leaveLine: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  leaveButton: { flexDirection: 'row', gap: space.xs, minHeight: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md + 2 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, paddingVertical: space.sm },
  dateTile: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
})
