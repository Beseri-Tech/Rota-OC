import { Stack } from 'expo-router'

import { pageOptions, TabStack } from '@/components/tab-stack'

export default function LeaveLayout() {
  return (
    <TabStack title="My Leave">
      <Stack.Screen name="leave-requests" options={pageOptions('Leave requests')} />
      <Stack.Screen name="leave-requests-new" options={pageOptions('New leave request')} />
    </TabStack>
  )
}
