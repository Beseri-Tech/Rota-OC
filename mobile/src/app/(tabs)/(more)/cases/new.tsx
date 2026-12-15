import { Stack } from 'expo-router'

import { pageOptions } from '@/components/tab-stack'
import { NewCase } from '@/screens/cases/new'

export default function NewCaseRoute() {
  return (
    <>
      <Stack.Screen options={pageOptions('New case')} />
      <NewCase />
    </>
  )
}
