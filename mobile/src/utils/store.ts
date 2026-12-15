import { useSyncExternalStore } from 'react'

/** A tiny external store: get/set plus a hook. */
export function createStore<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (next: T) => {
      value = next
      listeners.forEach(l => l())
    },
    useValue: () =>
      useSyncExternalStore(
        l => (listeners.add(l), () => void listeners.delete(l)),
        () => value,
      ),
  }
}
