/**
 * Where a notice opens in the app, from its kind and its web link (`/my-oncall?period=…`, `/my-leave?period=…`).
 * Used for push taps and Inbox taps alike. Unknown goes to the Inbox.
 */
export type NoticeRoute =
  | { pathname: '/(tabs)/(rota)' | '/(tabs)/(leave)'; params: { period?: string } }
  | { pathname: '/(tabs)/(more)/swaps' | '/(tabs)/(more)/leave-requests' | '/(tabs)/(inbox)'; params?: undefined }

export function noticeRoute(kind: string | null | undefined, link: string | null | undefined): NoticeRoute {
  const [rawPath, query = ''] = (link ?? '').split('#')[0].split('?')
  const path = rawPath.replace(/\/+$/, '').toLowerCase()
  const period = new URLSearchParams(query).get('period') ?? undefined
  const params = period ? { period } : {}

  if (kind?.startsWith('swap-') || path.startsWith('/swaps')) return { pathname: '/(tabs)/(more)/swaps' }
  if (path.startsWith('/leave-requests')) return { pathname: '/(tabs)/(more)/leave-requests' }
  if (path === '/my-leave' || path.startsWith('/my-leave/')) return { pathname: '/(tabs)/(leave)', params }
  if (path === '/my-oncall' || path.startsWith('/my-oncall/') || path.startsWith('/rota') || path.startsWith('/schedule'))
    return { pathname: '/(tabs)/(rota)', params }
  return { pathname: '/(tabs)/(inbox)' }
}
