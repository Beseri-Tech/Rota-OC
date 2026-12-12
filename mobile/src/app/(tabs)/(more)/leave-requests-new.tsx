import { Stack } from 'expo-router'

import { pageOptions } from '@/components/tab-stack'
import { NewLeaveRequest } from '@/screens/leave-requests/new'

export default function MoreNewLeaveRequestRoute() {
  return (
    <>
      <Stack.Screen options={pageOptions('New leave request')} />
      <NewLeaveRequest />
    </>
  )
}
