import { MutationCache, type Query, QueryClient, focusManager, onlineManager } from '@tanstack/react-query'
import type { Persister } from '@tanstack/react-query-persist-client'
import NetInfo from '@react-native-community/netinfo'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import * as SQLite from 'expo-sqlite'
import { AppState } from 'react-native'

import { onWipe, session } from './session'

onlineManager.setEventListener(setOnline => NetInfo.addEventListener(s => setOnline(s.isConnected !== false)))
// The app coming back to the front counts as focus: the screens on show reload what is stale, and timed checks pause in the background.
focusManager.setEventListener(setFocused => {
  const sub = AppState.addEventListener('change', s => setFocused(s === 'active'))
  return () => sub.remove()
})

const DAY = 24 * 60 * 60 * 1000
export const CACHE_MAX_AGE = 7 * DAY

export const queryClient: QueryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, gcTime: CACHE_MAX_AGE, retry: 1 } },
  // Any change (a swap above all) may show on the Timetable and Home's tiles.
  mutationCache: new MutationCache({
    onSuccess: () => { for (const key of ['timetable', 'oncall-now']) queryClient.invalidateQueries({ queryKey: [key] }) },
  }),
})

// Encrypted persistence: expo-sqlite built with SQLCipher, random key kept in SecureStore.
// Any failure (for example Expo Go, which has no SQLCipher) leaves the cache in memory only: never plaintext on disk.
const DB_NAME = 'rota-cache.db'
const KEY_NAME = 'rota.cache-key'
const keyOpts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }

let dbPromise: Promise<SQLite.SQLiteDatabase | null> | null = null
function openDb() {
  dbPromise ??= (async () => {
    try {
      let key = await SecureStore.getItemAsync(KEY_NAME, keyOpts)
      if (!key) {
        key = Array.from(Crypto.getRandomBytes(32), b => b.toString(16).padStart(2, '0')).join('')
        await SecureStore.setItemAsync(KEY_NAME, key, keyOpts)
      }
      const db = await SQLite.openDatabaseAsync(DB_NAME)
      await db.execAsync(`PRAGMA key = "x'${key}'";`)
      await db.execAsync('CREATE TABLE IF NOT EXISTS cache (id INTEGER PRIMARY KEY, body TEXT NOT NULL);')
      return db
    } catch {
      return null
    }
  })()
  return dbPromise
}

export const persister: Persister = {
  persistClient: async client => {
    if (!session.get().signedIn) return
    const db = await openDb()
    await db?.runAsync('INSERT OR REPLACE INTO cache (id, body) VALUES (1, ?)', JSON.stringify(client))
  },
  restoreClient: async () => {
    if (!session.get().signedIn) return undefined
    const db = await openDb()
    const row = await db?.getFirstAsync<{ body: string }>('SELECT body FROM cache WHERE id = 1')
    return row ? JSON.parse(row.body) : undefined
  },
  removeClient: async () => {
    const db = await openDb()
    await db?.runAsync('DELETE FROM cache')
  },
}

// Sign-out: empty the query cache, delete the database file and its key.
onWipe(async () => {
  queryClient.clear()
  const db = await dbPromise
  dbPromise = null
  await db?.closeAsync().catch(() => {})
  await SQLite.deleteDatabaseAsync(DB_NAME).catch(() => {})
  await SecureStore.deleteItemAsync(KEY_NAME, keyOpts).catch(() => {})
})

/** Patient data (case log, ETAP): kept in memory only and dropped quickly; never written to the encrypted database. */
export const PATIENT_GC = 5 * 60 * 1000
export const shouldDehydrateQuery = (query: Query) => {
  const root = String(query.queryKey[0])
  return query.state.status === 'success' && !root.startsWith('case') && !root.startsWith('etap')
}

/** Nothing resumes saved mutations, and a paused one (a case saved offline) would carry patient data to disk: never persist them. */
export const shouldDehydrateMutation = () => false
