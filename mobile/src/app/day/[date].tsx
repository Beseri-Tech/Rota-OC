import { useLocalSearchParams } from 'expo-router'

import { DaySheet } from '@/screens/rota/day-sheet'

export default function DayRoute() {
  const { date, periodId } = useLocalSearchParams<{ date: string; periodId: string }>()
  return <DaySheet date={date} periodId={periodId} />
}
