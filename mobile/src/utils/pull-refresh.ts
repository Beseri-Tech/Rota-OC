import { useState } from 'react'

/** The pull-to-refresh spinner for the user's own pull only: background reloads (app back in front, timed checks) stay silent. */
export function usePullRefresh(refresh: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false)
  const onRefresh = () => {
    setRefreshing(true)
    void refresh().finally(() => setRefreshing(false))
  }
  return { refreshing, onRefresh }
}
