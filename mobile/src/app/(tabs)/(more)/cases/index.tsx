import { Stack } from 'expo-router'

import { pageOptions } from '@/components/tab-stack'
import { CaseLog } from '@/screens/cases'

/** The screen's own New case button is the one way in; no header + as well. */
export default function CasesRoute() {
  return (
    <>
      <Stack.Screen options={pageOptions('Case log')} />
      <CaseLog />
    </>
  )
}
