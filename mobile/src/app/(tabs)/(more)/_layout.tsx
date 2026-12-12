import { Stack } from 'expo-router'

import { pageOptions, TabStack } from '@/components/tab-stack'

export default function MoreLayout() {
  return (
    <TabStack title="More">
      <Stack.Screen name="change-password" options={pageOptions('Change password')} />
      <Stack.Screen name="swaps" options={pageOptions('Swaps')} />
    </TabStack>
  )
}
