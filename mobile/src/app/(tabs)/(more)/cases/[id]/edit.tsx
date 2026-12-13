import { Stack, useLocalSearchParams } from 'expo-router'

import { pageOptions } from '@/components/tab-stack'
import { EditCase } from '@/screens/cases/edit'

export default function EditCaseRoute() {
  const { id, month } = useLocalSearchParams<{ id: string; month: string }>()
  return (
    <>
      <Stack.Screen options={pageOptions('Edit case')} />
      <EditCase id={id} month={month} />
    </>
  )
}
