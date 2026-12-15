import { Stack } from 'expo-router'

import { pageOptions, TabStack } from '@/components/tab-stack'

export default function MoreLayout() {
  return (
    <TabStack title="More">
      <Stack.Screen name="change-password" options={pageOptions('Change password')} />
      <Stack.Screen name="connection-test" options={pageOptions('Connection test')} />
      <Stack.Screen name="swaps" options={pageOptions('Swaps')} />
      <Stack.Screen name="leave-requests" options={pageOptions('Leave requests')} />
      <Stack.Screen name="leave-requests-new" options={pageOptions('New leave request')} />
    </TabStack>
  )
}
