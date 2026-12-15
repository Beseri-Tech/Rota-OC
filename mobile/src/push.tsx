import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { useRouter } from 'expo-router'
import * as SecureStore from 'expo-secure-store'
import { useEffect } from 'react'
import { AppState, Linking, Platform } from 'react-native'

import { queryClient } from '@/api/cache'
import { post, put } from '@/api/client'
import { useNotifications } from '@/api/queries'
import { noticeRoute } from '@/push-link'
import { createStore } from '@/utils/store'

// Push (plan, section D): the server sends a generic text plus { notificationId, link }; the real content stays behind sign-in.
const DECLINED_KEY = 'rota.push.declined'

export type PushStatus = 'unknown' | 'undetermined' | 'granted' | 'denied'
/** declined: the officer chose "Not now" on the Home card, so it never shows again. */
export const pushState = createStore<{ status: PushStatus; declined: boolean }>({ status: 'unknown', declined: false })

const warn = (what: string, e: unknown) => console.warn(`push: ${what}`, e)

// Show the banner while the app is open; the inbox refresh below keeps the list and tab badge in step.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
})

async function refreshStatus() {
  try {
    const p = await Notifications.getPermissionsAsync()
    pushState.set({ ...pushState.get(), status: p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied' })
  } catch (e) { warn('permission status', e) }
}

// The token last sent this session: the server already has it, so it is not sent again.
let sent: string | undefined

async function sendToken(token: string) {
  if (token === sent) return
  sent = token
  try { await put('/api/devices/me/push-token', { token }) } catch (e) { sent = undefined; warn('token', e) }
}

async function registerToken() {
  try {
    if (!Device.isDevice || !(await Notifications.getPermissionsAsync()).granted) return
    // The phone's own token (FCM on Android, APNs on iPhone); the server sends straight to Google / Apple.
    const { data } = await Notifications.getDevicePushTokenAsync()
    await sendToken(String(data))
  } catch (e) { warn('token', e) }   // Expo Go, no FCM key yet: nothing to show
}

/** Asks the system once (the Android channel already exists, which Android 13+ needs first). */
export async function askForPush() {
  try {
    await Notifications.requestPermissionsAsync()
  } catch (e) { warn('permission request', e) }
  await refreshStatus()
  void registerToken()
}

export function declinePush() {
  pushState.set({ ...pushState.get(), declined: true })
  void SecureStore.setItemAsync(DECLINED_KEY, '1')
}

/** More > Notifications: ask while it can still be asked, otherwise the phone's settings. */
export function openPushSettings() {
  if (pushState.get().status === 'undetermined') void askForPush()
  else void Linking.openSettings()
}

/** Mount once while signed in, inside the router and query provider. */
export function usePush() {
  const router = useRouter()
  const unread = useNotifications().data?.unread
  const last = Notifications.useLastNotificationResponse()

  useEffect(() => {
    sent = undefined   // mounts once per sign-in: a new sign-in is a new device on the server, which needs the token
    void (async () => {
      pushState.set({ ...pushState.get(), declined: (await SecureStore.getItemAsync(DECLINED_KEY)) === '1' })
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', { name: 'Rota-OC', importance: AndroidImportance.HIGH }).catch(e => warn('channel', e))
      }
      await refreshStatus()
      void registerToken()
    })()
    // A notice usually means data changed (a rota in review, a swap, leave): refresh everything, not just the Inbox.
    const inbox = () => void queryClient.invalidateQueries()
    const subs = [
      Notifications.addNotificationReceivedListener(inbox),
      // Fires on every token fetch too (getDevicePushTokenAsync), so it must not fetch again: that looped.
      Notifications.addPushTokenListener(t => void sendToken(String(t.data))),
      // Back from the phone's settings: pick up a changed permission.
      // Pushes that arrived in the background ran no code here: reload what they change, however fresh the cache.
      AppState.addEventListener('change', s => {
        if (s !== 'active') return
        void refreshStatus().then(registerToken)
        for (const key of ['notifications', 'swaps']) void queryClient.invalidateQueries({ queryKey: [key] })
      }),
    ]
    return () => subs.forEach(s => s.remove())
  }, [])

  // Icon badge follows the unread count.
  useEffect(() => {
    if (unread !== undefined) void Notifications.setBadgeCountAsync(unread).catch(() => {})
  }, [unread])

  // Tap, also the one that cold-started the app. The lock overlay sits above the router, so this lands behind it.
  useEffect(() => {
    if (!last || last.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return
    // The server sends the data as JSON; notificationId may arrive as a number or a numeric string.
    const { notificationId: rawId, kind, link } = last.notification.request.content.data as { notificationId?: number | string; kind?: string; link?: string | null }
    const notificationId = Number(rawId)
    Notifications.clearLastNotificationResponse()
    if (notificationId > 0) {
      post(`/api/notifications/${notificationId}/read`)
        .catch(e => warn('mark read', e))
        .finally(() => void queryClient.invalidateQueries({ queryKey: ['notifications'] }))
    }
    void queryClient.invalidateQueries()
    router.navigate(noticeRoute(kind, link))
  }, [last, router])
}

/** Renders nothing: gives the router and query provider something to host usePush. */
export function PushHandler() {
  usePush()
  return null
}
