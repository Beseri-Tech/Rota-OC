/** Web path from a push (`data.link`) to an app route. Unknown or empty goes to the Inbox. */
export type PushRoute = '/(tabs)/(rota)' | '/(tabs)/(leave)' | '/(tabs)/(inbox)'

export function linkToRoute(link: string | null | undefined): PushRoute {
  const path = (link ?? '').split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase()
  if (path === '/my-leave' || path.startsWith('/my-leave/')) return '/(tabs)/(leave)'
  // ponytail: swaps have no screen yet, so /swaps* lands in the Inbox like unknown links.
  if (path.startsWith('/swaps')) return '/(tabs)/(inbox)'
  if (path === '/my-oncall' || path.startsWith('/my-oncall/') || path.startsWith('/rota') || path.startsWith('/schedule')) return '/(tabs)/(rota)'
  return '/(tabs)/(inbox)'
}
