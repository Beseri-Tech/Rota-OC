import { differenceInCalendarDays, format, isToday } from 'date-fns'
import { useRouter } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { type ReactNode, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'

import { WEB_URL } from '@/api/client'
import { useNotifications, useReadNotifications } from '@/api/queries'
import { noticeRoute } from '@/push-link'
import type { AppNotification } from '@/api/types'
import { Empty, ErrorState, Freshness, Icon, type IconName, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'
import { usePullRefresh } from '@/utils/pull-refresh'

// Kinds from api/Rota.Api/Services/Notifier.cs. One icon size and weight; teal for rota events, neutral for the rest.
const ICONS: Record<string, IconName> = {
  'published': { ios: 'calendar', md: 'calendar_month' },
  'review': { ios: 'doc.text.magnifyingglass', md: 'rate_review' },
  'shift-changed': { ios: 'calendar.badge.clock', md: 'event_repeat' },
  'period-open': { ios: 'calendar.badge.plus', md: 'edit_calendar' },
  'swap-request': { ios: 'arrow.left.arrow.right', md: 'swap_horiz' },
  'swap-accepted': { ios: 'arrow.left.arrow.right', md: 'swap_horiz' },
  'swap-declined': { ios: 'arrow.left.arrow.right', md: 'swap_horiz' },
  'swap-cancelled': { ios: 'arrow.uturn.backward', md: 'undo' },
  'confirmed-leave': { ios: 'beach.umbrella', md: 'beach_access' },
  'points': { ios: 'star', md: 'star' },
  'feedback': { ios: 'ladybug', md: 'bug_report' },
}
const NEUTRAL = new Set(['feedback', 'points'])
const BELL: IconName = { ios: 'bell', md: 'notifications' }

/** "9:12 am" today, "Thu" this week, "2 Dec" before that. */
function when(d: Date) {
  if (isToday(d)) return format(d, 'h:mm a').toLowerCase()
  return differenceInCalendarDays(new Date(), d) < 7 ? format(d, 'EEE') : format(d, 'd MMM')
}

type Shown = { title: string; detail: ReactNode; group?: string; webLink?: string }

/**
 * Write each notice for the event (design review): the change or action first, the received time kept apart.
 * Parses the server's sentences (AdminRotaEndpoints, PeriodOpener, AdminEndpoints, FeedbackEndpoints); anything
 * that doesn't match shows as sent.
 */
function present(n: AppNotification, strong: (s: string) => ReactNode): Shown {
  const body = n.body ?? ''
  if (n.kind === 'shift-changed') {
    const m = /now on call on (.+?) instead of (.+?)\.?$/.exec(body)
    if (m) return { title: 'Your on-call date changed', detail: <>Now {strong(m[1])} · Previously {m[2]}</> }
  }
  if (n.kind === 'published') {
    const m = /^(.+) rota is published$/.exec(n.title)
    if (m) return { title: `${m[1]} rota published`, detail: 'View your assigned dates.' }
  }
  if (n.kind === 'period-open') {
    const enter = /^Enter your leave for (.+)$/.exec(n.title)
    const until = /until (.+?)\.?$/.exec(body)
    if (enter) return { title: 'Leave entry is open', detail: `${enter[1]} · Enter dates by ${until?.[1] ?? 'the deadline'}.`, group: enter[1] }
    const opens = /^(.+?) (?:now )?opens (?:on .+|tomorrow|in about an hour)$/.exec(n.title)
    const at = /opens on (.+?)\.?$/.exec(body)
    if (opens) return { title: 'Leave entry opening', detail: `${opens[1]}${at ? ` · Opens ${at[1]}` : ''}.`, group: opens[1] }
  }
  if (n.kind === 'feedback') {
    const m = /^New (?:app )?feedback: (.+)$/.exec(n.title)
    const category = m?.[1] ?? 'Feedback'
    return {
      title: /^bug$/i.test(category) ? 'Bug report received' : `${category} feedback received`,
      detail: body || null,
      webLink: n.link ? `${WEB_URL}${n.link}` : undefined,
    }
  }
  return { title: n.title, detail: body || null }
}

type Row = { n: AppNotification; shown: Shown; earlier: { n: AppNotification; shown: Shown }[] }

/** Newest first; leave reminders for the same period fold under the newest one. */
function build(items: AppNotification[], strong: (s: string) => ReactNode) {
  const rows: Row[] = []
  const byGroup = new Map<string, Row>()
  for (const n of [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const shown = present(n, strong)
    const head = shown.group ? byGroup.get(shown.group) : undefined
    if (head) { head.earlier.push({ n, shown }); continue }
    const row = { n, shown, earlier: [] }
    if (shown.group) byGroup.set(shown.group, row)
    rows.push(row)
  }
  const sections: { title: string; rows: Row[] }[] = [{ title: 'Today', rows: [] }, { title: 'This week', rows: [] }, { title: 'Earlier', rows: [] }]
  for (const r of rows) {
    const d = new Date(r.n.createdAt)
    sections[isToday(d) ? 0 : differenceInCalendarDays(new Date(), d) < 7 ? 1 : 2].rows.push(r)
  }
  return sections.filter(s => s.rows.length)
}

export function Inbox() {
  const t = useTheme()
  const router = useRouter()
  const q = useNotifications()
  const pull = usePullRefresh(() => q.refetch())
  const { readOne, readAll } = useReadNotifications()
  const { fontScale } = useWindowDimensions()
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [onlyUnread, setOnlyUnread] = useState(false)
  const unread = q.data?.unread ?? 0
  const bigText = fontScale > 1.3   // large text: the received time moves under the title

  if (!q.data && q.error) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />

  const strong = (s: string) => <Text style={{ color: t.ink, fontWeight: '600' }}>{s}</Text>
  const items = q.data?.items ?? []
  const sections = build(onlyUnread ? items.filter(n => !n.read) : items, strong)

  const open = (n: AppNotification, shown: Shown) => {
    if (!n.read) readOne.mutate(n.id)
    if (shown.webLink) void WebBrowser.openBrowserAsync(shown.webLink)
    else {
      const to = noticeRoute(n.kind, n.link)
      if (to.pathname !== '/(tabs)/(inbox)') router.navigate(to)
    }
  }

  const line = (n: AppNotification, shown: Shown, sub = false) => {
    const neutral = NEUTRAL.has(n.kind) || !ICONS[n.kind]
    const time = <Text style={[styles.time, { color: n.read ? t.text3 : t.brand }]}>{when(new Date(n.createdAt))}</Text>
    return (
      <Pressable
        key={n.id}
        onPress={() => open(n, shown)}
        accessibilityRole="button"
        accessibilityLabel={`${n.read ? '' : 'Unread. '}${shown.title}`}
        // Unread: a tinted row with a teal edge, coloured icon, bold title. Read: plain row, grey icon, muted text.
        style={({ pressed }) => [styles.row, sub && styles.subRow,
          !n.read && { backgroundColor: t.brandSoft + '8c' },
          pressed && { backgroundColor: t.surface }]}>
        {n.read ? null : <View style={[styles.edge, { backgroundColor: t.brand }]} />}
        {sub ? <View style={styles.iconSpace} /> : (
          <View>
            <View style={[styles.icon, { backgroundColor: n.read ? t.surface : neutral ? t.card : t.brandSoft }]}>
              <Icon name={ICONS[n.kind] ?? BELL} color={n.read ? t.text3 : neutral ? t.text2 : t.brand} size={18} />
            </View>
            {/* Unread: a teal dot on the icon's corner, ringed in the card colour so it stays crisp. */}
            {n.read ? null : <View style={[styles.dot, { backgroundColor: t.brand, borderColor: t.card }]} />}
          </View>
        )}
        <View style={{ flex: 1, gap: 3 }}>
          <View style={styles.titleLine}>
            <Text style={[styles.title, { color: n.read ? t.text2 : t.ink, fontWeight: n.read ? '400' : '700' }]}>{shown.title}</Text>
            {bigText ? null : time}
          </View>
          {shown.detail ? <Text style={[styles.detail, { color: n.read ? t.text3 : t.text2 }]} numberOfLines={n.read ? 2 : 3}>{shown.detail}</Text> : null}
          {bigText ? time : null}
        </View>
      </Pressable>
    )
  }

  const filter = (on: boolean, label: string, press: () => void) => (
    <Pressable onPress={press} accessibilityRole="tab" accessibilityState={{ selected: on }}
      style={[styles.filter, on ? { backgroundColor: t.ink } : { backgroundColor: t.card, borderColor: t.line, borderWidth: StyleSheet.hairlineWidth }]}>
      <Text style={[ui.meta, { color: on ? t.card : t.text2, fontWeight: '600' }]}>{label}</Text>
    </Pressable>
  )

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl {...pull} tintColor={t.brand} />}>
      {items.length > 0 ? (
        <View style={styles.toolbar}>
          <View style={styles.filters} accessibilityRole="tablist">
            {filter(!onlyUnread, 'All', () => setOnlyUnread(false))}
            {filter(onlyUnread, unread > 0 ? `Unread · ${unread}` : 'Unread', () => setOnlyUnread(true))}
          </View>
          {unread > 0 ? (
            <Pressable onPress={() => readAll.mutate()} hitSlop={10} accessibilityRole="button" style={styles.markAll}>
              <Icon name={{ ios: 'checkmark.circle', md: 'done_all' }} color={t.brand} size={16} />
              <Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>Mark all read</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {sections.length === 0 ? (
        q.isLoading ? <Empty title="Loading..." /> : (
          <View style={styles.caughtUp}>
            <View style={[styles.caughtIcon, { backgroundColor: t.brandSoft }]}>
              <Icon name={{ ios: 'checkmark', md: 'check' }} color={t.brand} size={30} />
            </View>
            <Text style={[ui.h2, { color: t.ink }]}>{onlyUnread ? 'No unread notices' : "You're all caught up"}</Text>
            <Text style={[ui.meta, { color: t.text2, textAlign: 'center' }]}>Rota updates, swaps and leave reminders show up here.</Text>
          </View>
        )
      ) : (
        sections.map(s => (
          <View key={s.title} style={{ gap: space.sm }}>
            <View style={styles.heading}>
              <Text style={[styles.headingText, { color: t.ink }]} accessibilityRole="header">{s.title}</Text>
              <View style={[styles.count, { backgroundColor: t.brandSoft }]}>
                <Text style={[styles.countText, { color: t.brand }]}>{s.rows.length}</Text>
              </View>
            </View>
            {/* Inset cards with a fine border, matching Home. */}
            <View style={[styles.block, { backgroundColor: t.card, borderColor: t.line }]}>
              {s.rows.map((r, i) => {
                const isOpen = expanded.has(r.n.id)
                return (
                  <View key={r.n.id}>
                    {i > 0 ? <View style={[styles.divider, { backgroundColor: t.line }]} /> : null}
                    {line(r.n, r.shown)}
                    {r.earlier.length > 0 ? (
                      <>
                        <Pressable
                          onPress={() => setExpanded(prev => { const next = new Set(prev); if (isOpen) next.delete(r.n.id); else next.add(r.n.id); return next })}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: isOpen }}
                          style={[styles.more, { backgroundColor: t.surface }]}>
                          <Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>
                            {isOpen ? 'Hide earlier reminders' : `${r.earlier.length} earlier ${r.earlier.length === 1 ? 'reminder' : 'reminders'}`}
                          </Text>
                          <Icon name={isOpen ? { ios: 'chevron.up', md: 'expand_less' } : { ios: 'chevron.down', md: 'expand_more' }} color={t.brand} size={16} />
                        </Pressable>
                        {isOpen ? r.earlier.map(e => line(e.n, e.shown, true)) : null}
                      </>
                    ) : null}
                  </View>
                )
              })}
            </View>
          </View>
        ))
      )}
      <Freshness updatedAt={q.dataUpdatedAt} error={q.data ? q.error : null} onRetry={() => void q.refetch()} />
    </ScrollView>
  )
}

const ICON = 38
const PAD = space.md
const TEXT_LEFT = PAD + ICON + space.sm + 4

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.xl, gap: space.lg },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' },
  filters: { flexDirection: 'row', gap: space.sm },
  filter: { minHeight: 40, borderRadius: radius.pill, paddingHorizontal: space.md, justifyContent: 'center' },
  markAll: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 40 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xs },
  headingText: { fontSize: 15, fontWeight: '600' },
  count: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  countText: { fontSize: 12, fontWeight: '600' },
  block: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm + 4, paddingHorizontal: PAD, paddingVertical: space.md },
  subRow: { paddingTop: space.sm },
  divider: { marginLeft: TEXT_LEFT, height: StyleSheet.hairlineWidth },
  // Rounded-square category tiles, so notices read differently from people (round avatars).
  icon: { width: ICON, height: ICON, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  iconSpace: { width: ICON },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  dot: { position: 'absolute', top: -3, right: -3, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  titleLine: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  title: { flex: 1, fontSize: 16, lineHeight: 21 },
  time: { fontSize: 12, lineHeight: 21, fontWeight: '600' },
  detail: { fontSize: 14, lineHeight: 20 },
  more: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginLeft: TEXT_LEFT, marginRight: PAD, marginBottom: space.md, marginTop: -space.xs, alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: space.sm + 4, minHeight: 30 },
  caughtUp: { alignItems: 'center', gap: space.sm, paddingVertical: space.xl * 2, paddingHorizontal: space.lg },
  caughtIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
})
