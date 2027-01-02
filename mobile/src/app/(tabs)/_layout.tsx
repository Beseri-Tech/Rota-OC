import { NativeTabs } from 'expo-router/native-tabs'

import { useMe, useNotifications } from '@/api/queries'
import { useTheme } from '@/theme'

export default function TabsLayout() {
  const t = useTheme()
  const unread = useNotifications().data?.unread ?? 0
  // No leave entry on a rota the admin assigns by hand (specialists always).
  const me = useMe().data
  const noLeave = me?.duty === 'Specialist' || (!!me?.duty && !!me.manualDuties?.includes(me.duty))
  return (
    <NativeTabs
      tintColor={t.brand}
      iconColor={{ default: t.text2, selected: t.brand }}
      labelStyle={{ default: { color: t.text2 }, selected: { color: t.brand } }}
      backgroundColor={t.card}
      indicatorColor={t.brandSoft}
      labelVisibilityMode="labeled">
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(rota)">
        <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
        <NativeTabs.Trigger.Label>Rota</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(leave)" hidden={noLeave}>
        <NativeTabs.Trigger.Icon sf="calendar.badge.plus" md="edit_calendar" />
        <NativeTabs.Trigger.Label>My Leave</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(inbox)">
        <NativeTabs.Trigger.Icon sf={{ default: 'bell', selected: 'bell.fill' }} md="notifications" />
        <NativeTabs.Trigger.Label>Inbox</NativeTabs.Trigger.Label>
        {unread > 0 ? <NativeTabs.Trigger.Badge>{String(unread)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(more)">
        <NativeTabs.Trigger.Icon sf="ellipsis.circle" md="more_horiz" />
        <NativeTabs.Trigger.Label>More</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  )
}
