import { Stack, useLocalSearchParams } from 'expo-router'

import { pageOptions } from '@/components/tab-stack'
import { CaseDetail } from '@/screens/cases/detail'

export default function CaseDetailRoute() {
  const { id, month } = useLocalSearchParams<{ id: string; month: string }>()
  return (
    <>
      <Stack.Screen options={pageOptions('Case')} />
      <CaseDetail id={id} month={month} />
    </>
  )
}
