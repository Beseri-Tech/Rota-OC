import { useLocalSearchParams } from 'expo-router'

import type { Duty, ShiftSlot } from '@/api/types'
import { DaySheet } from '@/screens/rota/day-sheet'

export default function DayRoute() {
  const { date, periodId, duty, slot } = useLocalSearchParams<{ date: string; periodId?: string; duty?: Duty; slot?: ShiftSlot }>()
  return <DaySheet date={date} periodId={periodId} duty={duty} slot={slot} />
}
