import { format, parseISO } from 'date-fns'
import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useMe, usePersonPlace, useRota } from '@/api/queries'
import type { Duty, ShiftSlot } from '@/api/types'
import { ContactButtons } from '@/components/contact'
import { Avatar, Button, Icon, styles as ui } from '@/components/ui'
import { SLOT_ROLE, useTimetableCell } from '@/screens/home-oncall'
import { canAskForSwap } from '@/screens/swaps/logic'
import { radius, space, useTheme } from '@/theme'
import { todayIso } from '@/utils/dates'

/**
 * Who is on call on one day: from the user's own rota (periodId), or another rota's slot (duty and slot, from Home's
 * other cards) read from the timetable. Sized to its content (sheet detent fitToContents), so no flex: 1 here.
 */
export function DaySheet({ date, periodId, duty, slot }: { date: string; periodId?: string; duty?: Duty; slot?: ShiftSlot }) {
  const t = useTheme()
  const { bottom } = useSafeAreaInsets()   // room for Android's 3-button bar (0 with gesture navigation)
  const router = useRouter()
  const rota = useRota(periodId)
  const me = useMe()
  const other = useTimetableCell(date, duty, slot)
  const day = duty
    ? other.day && { ...other.day, personId: other.cell?.personId ?? null, personName: other.cell?.name ?? null, personPhone: other.cell?.phone }
    : rota.data?.days.find(d => d.date === date)
  // Their clinic, else their department (second callers and specialists).
  const place = usePersonPlace(day?.personId).data
  const placeText = place?.clinicName ?? (place?.department ? `${place.department === 'Paeds' ? 'PAEDS' : 'OMFS'} department` : null)
  // The same rota's other lines that day: second callers' day call, the PAEDS specialist.
  const ownDuty = rota.data?.period.duty ?? 'Primary'
  const others = duty ? [] : (rota.data?.days ?? []).filter(d => d.date === date && d !== day && d.personName)
  const role = duty && slot ? SLOT_ROLE[duty][slot] ?? 'On call' : 'On call'
  const mine = !!day?.personId && day.personId === me.data?.personId
  const chip = day?.holidayName ?? (day?.isWeekendHoliday ? 'Weekend' : 'Weekday')

  return (
    <View style={[styles.sheet, { backgroundColor: t.card, paddingBottom: styles.sheet.paddingBottom + bottom }]}>
      <View style={[styles.handle, { backgroundColor: t.line }]} />
      <View style={styles.head}>
        <Text style={[ui.h2, { color: t.ink, flex: 1 }]} accessibilityRole="header">{format(parseISO(date), 'EEEE, d MMMM')}</Text>
        {day ? (
          <View style={[styles.chip, { backgroundColor: day.holidayName ? t.okBg : t.surface, borderColor: t.line }]}>
            <Text style={[ui.meta, { color: day.holidayName ? t.okText : t.text2 }]}>{chip}</Text>
          </View>
        ) : null}
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} style={[styles.close, { backgroundColor: t.surface }]}>
          <Icon name={{ ios: 'xmark', md: 'close' }} color={t.text2} size={18} />
        </Pressable>
      </View>

      {day?.personName ? (
        <View style={styles.person}>
          <Avatar name={day.personName} mine={mine} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[ui.meta, { color: t.text2 }]}>{mine ? `${role} · You` : role}</Text>
            <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>{day.personName}</Text>
            {placeText ? <Text style={[ui.meta, { color: t.text2 }]}>{placeText}</Text> : null}
          </View>
        </View>
      ) : (
        <Text style={[ui.body, { color: t.text2 }]}>
          {day ? 'No one assigned' : rota.isLoading || other.isLoading ? 'Loading...' : 'No rota for this day'}
        </Text>
      )}
      {day?.personName && day.personPhone && !mine ? <ContactButtons name={day.personName} phone={day.personPhone} /> : null}
      {others.map(d => (
        <Text key={d.slot} style={[ui.body, { color: t.text2 }]}>
          {(d.slot && SLOT_ROLE[ownDuty][d.slot]) ?? 'On call'}: <Text style={{ color: t.ink, fontWeight: '600' }}>{d.personName}{d.personId === me.data?.personId ? ' (you)' : ''}</Text>
        </Text>
      ))}
      {!duty && rota.data?.inReview ? <Text style={[ui.meta, { color: t.text2 }]}>This rota is in review and may change.</Text> : null}
      {mine && periodId && canAskForSwap(rota.data, date, todayIso()) ? (
        <Button title="Ask for a swap" kind="quiet" onPress={() => router.replace({ pathname: '/swap/new', params: { date, periodId } })} />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xl, gap: space.md + 4 },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, marginBottom: space.xs },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chip: { borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: space.sm + 4, paddingVertical: space.xs },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 52 },
})
