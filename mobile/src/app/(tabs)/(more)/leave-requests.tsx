import { Stack } from 'expo-router'

import { pageOptions } from '@/components/tab-stack'
import { LeaveRequests } from '@/screens/leave-requests'

export default function MoreLeaveRequestsRoute() {
  return (
    <>
      <Stack.Screen options={pageOptions('Leave requests')} />
      <LeaveRequests />
    </>
  )
}
