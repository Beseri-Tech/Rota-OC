import { Stack } from 'expo-router'

import { pageOptions, TabStack } from '@/components/tab-stack'

export default function RotaLayout() {
  return (
    <TabStack title="Rota">
      <Stack.Screen name="timetable" options={pageOptions('Timetable')} />
    </TabStack>
  )
}
