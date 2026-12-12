import { format, parseISO } from 'date-fns'
import { StyleSheet, Text, View } from 'react-native'

import { useMe, useRota } from '@/api/queries'
import { styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

const initials = (name: string) =>
  name.split(/\s+/).filter(w => w && w[0] === w[0].toUpperCase()).slice(0, 2).map(w => w[0]).join('') || name.charAt(0).toUpperCase()

/** Who is on call on one day. Read only: swap actions come later. */
export function DaySheet({ date, periodId }: { date: string; periodId: string }) {
  const t = useTheme()
  const rota = useRota(periodId)
  const me = useMe()
  const day = rota.data?.days.find(d => d.date === date)
  const mine = !!day?.personId && day.personId === me.data?.personId
  const kind = day?.holidayName ? 'Public holiday' : day?.isWeekendHoliday ? 'Weekend' : 'Weekday'

  return (
    <View style={[styles.page, { backgroundColor: t.appBg }]}>
      <View style={styles.head}>
        <Text style={[ui.h2, { color: t.ink, flex: 1 }]}>{format(parseISO(date), 'EEE d MMMM')}</Text>
        <View style={[styles.pill, { backgroundColor: day?.holidayName ? t.okBg : t.surface }]}>
          <Text style={[ui.meta, { color: day?.holidayName ? t.okText : t.text2 }]}>{day?.holidayName ?? kind}</Text>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: t.card, borderColor: t.line, borderWidth: StyleSheet.hairlineWidth }]}>
        <Text style={[ui.label, { color: t.text3, marginLeft: 0 }]}>On call</Text>
        {day?.personName ? (
          <View style={styles.person}>
            <View style={[styles.avatar, { backgroundColor: mine ? t.brand : t.surface }]}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: mine ? t.onBrand : t.text2 }}>{initials(day.personName)}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[ui.body, { color: t.ink, fontWeight: '600' }]}>{mine ? 'You' : day.personName}</Text>
              {mine ? <Text style={[ui.meta, { color: t.text3 }]}>{day.personName}</Text> : null}
            </View>
          </View>
        ) : (
          <Text style={[ui.body, { color: t.text3 }]}>
            {day ? 'No one assigned' : rota.isLoading ? 'Loading...' : 'No rota for this day'}
          </Text>
        )}
      </View>
      {rota.data?.inReview ? <Text style={[ui.meta, { color: t.text3 }]}>This rota is still in review and may change.</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: space.lg, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pill: { borderRadius: radius.pill, paddingHorizontal: space.sm + 4, paddingVertical: space.xs },
  card: { borderRadius: radius.card, padding: space.md, gap: space.sm },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 52 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
})
