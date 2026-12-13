import { Stack } from 'expo-router'

import { pageOptions } from '@/components/tab-stack'
import { EtapProfile } from '@/screens/etap/profile'

export default function EtapProfileRoute() {
  return (
    <>
      <Stack.Screen options={pageOptions('ETAP profile')} />
      <EtapProfile />
    </>
  )
}
