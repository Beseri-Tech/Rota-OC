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


/**
 * An incoming web link (`https://rota-oc.zogami.uk/my-leave?period=…` or just `/my-leave?…`) as an app path.
 * Same mapping as push taps. Paths that are not web pages are returned unchanged.
 */
export function appPathFromLink(link: string): string {
  const rest = link.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '')
  // Only the website's own pages are remapped. Anything else (the plain launch, the dev client's URL) passes through,
  // or every launch would land on the Inbox.
  const path = rest.split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase()
  if (!/^\/(my-leave|my-oncall|rota|schedule|swaps|leave-requests|notifications)(\/|$)/.test(path)) return link
  const r = noticeRoute(null, rest)
  const period = r.params?.period
  return period ? `${r.pathname}?period=${encodeURIComponent(period)}` : r.pathname
}
