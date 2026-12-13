import { Stack } from 'expo-router'

import { pageOptions } from '@/components/tab-stack'
import { Etap } from '@/screens/etap'

export default function EtapRoute() {
  return (
    <>
      <Stack.Screen options={pageOptions('ETAP claim')} />
      <Etap />
    </>
  )
}
