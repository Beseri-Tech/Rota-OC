import { useRouter } from 'expo-router'

import { ChangePassword } from '@/screens/change-password'

export default function MoreChangePasswordRoute() {
  const router = useRouter()
  return <ChangePassword onDone={() => router.back()} />
}
