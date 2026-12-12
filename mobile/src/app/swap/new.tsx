import { useLocalSearchParams } from 'expo-router'

import { NewSwap } from '@/screens/swaps/new'

export default function NewSwapRoute() {
  const { date, periodId } = useLocalSearchParams<{ date: string; periodId: string }>()
  return <NewSwap date={date} periodId={periodId} />
}
