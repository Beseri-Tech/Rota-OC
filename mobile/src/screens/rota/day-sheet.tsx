import { format, parseISO } from 'date-fns'
import { StyleSheet, Text, View } from 'react-native'

import { useMe, useRota } from '@/api/queries'
import { styles as ui } from '@/components/ui'
import { space, useTheme } from '@/theme'

/** Who is on call on one day. Read only: swap actions come later. */
export function DaySheet({ date, periodId }: { date: string; periodId: string }) {
  const t = useTheme()
  const rota = useRota(periodId)
  const me = useMe()
  const day = rota.data?.days.find(d => d.date === date)
  const mine = !!day?.personId && day.personId === me.data?.personId

  return (
    <View style={[styles.page, { backgroundColor: t.appBg }]}>
      <Text style={[ui.h2, { color: t.ink }]}>{format(parseISO(date), 'EEEE d MMMM yyyy')}</Text>
      {day?.holidayName ? <Text style={[ui.body, { color: t.holidayText }]}>{day.holidayName}</Text> : null}
      <Text style={[ui.meta, { color: t.text3 }]}>On call</Text>
      <Text style={[ui.h1, { color: mine ? t.shiftText : t.ink }]}>
        {day ? (day.personName ?? 'No one assigned') : rota.isLoading ? 'Loading...' : 'No rota for this day'}
      </Text>
      {mine ? <Text style={[ui.body, { color: t.shiftText }]}>That is you.</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({ page: { flex: 1, padding: space.lg, gap: space.sm } })
