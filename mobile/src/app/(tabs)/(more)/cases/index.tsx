import { Stack, useRouter } from 'expo-router'
import { Pressable } from 'react-native'

import { Icon } from '@/components/ui'
import { pageOptions } from '@/components/tab-stack'
import { CaseLog } from '@/screens/cases'
import { useTheme } from '@/theme'

export default function CasesRoute() {
  const router = useRouter()
  const t = useTheme()
  return (
    <>
      <Stack.Screen
        options={{
          ...pageOptions('Case log'),
          headerRight: () => (
            <Pressable onPress={() => router.push('/(tabs)/(more)/cases/new')} accessibilityRole="button" accessibilityLabel="New case" hitSlop={10}>
              <Icon name={{ ios: 'plus', md: 'add' }} color={t.brand} size={24} />
            </Pressable>
          ),
        }}
      />
      <CaseLog />
    </>
  )
}
