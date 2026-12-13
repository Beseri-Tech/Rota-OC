import { appPathFromLink } from '@/push-link'

// App Links open the website's own paths; send them to the matching tab. The lock overlay sits above the router, so it still shows first.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return appPathFromLink(path)
}
