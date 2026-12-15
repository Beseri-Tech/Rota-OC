import { Alert } from 'react-native'

import { signOut } from '@/api/client'

export const confirmSignOut = () =>
  Alert.alert('Sign out of Rota-OC?', 'Saved data on this phone will be removed.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
  ])
