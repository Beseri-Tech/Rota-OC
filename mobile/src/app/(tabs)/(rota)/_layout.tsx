import { Stack } from 'expo-router'

import { sheetOptions, TabStack } from '@/components/tab-stack'

export default function RotaLayout() {
  return (
    <TabStack title="Rota">
      <Stack.Screen name="day/[date]" options={sheetOptions('On call')} />
    </TabStack>
  )
}
