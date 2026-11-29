/**
 * The storage contract `persisted()` writes through.
 *
 * `@solid-primitives/storage` used to own these types. The migration removed the
 * package, so the shapes the persistence drivers actually rely on live here: a
 * synchronous `localStorage`-like view, its promise-shaped twin, and the
 * cross-window broadcast pair.
 *
 * A sync `setItem` returns `false` when the value could not be stored, which is
 * how a quota failure reaches `persist.ts`. That return value is part of the
 * contract, not an accident: the alternative is a storage view that silently
 * drops a failed write.
 */
export type SyncStorage = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void | boolean
  removeItem(key: string): void
}

export type AsyncStorage = {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void> | void
  removeItem(key: string): Promise<void>
}

/** The enumerable form desktop namespaces use: they can list and clear their own keys. */
export type EnumerableAsyncStorage = AsyncStorage & {
  /** Every key, by index, as `Storage` enumerates its own. */
  key(index: number): Promise<string | undefined>
  /** How many keys the storage holds. */
  getLength(): Promise<number>
  /** Drops every value this namespace holds. */
  clear(): Promise<void>
}

/** One value another window wrote, as the broadcast channel delivered it. */
export type PersistenceSyncData = {
  key: string
  newValue: string
  timeStamp: number
  url?: string
}

export type PersistenceSyncCallback = (data: PersistenceSyncData) => void

/**
 * Subscribe and publish halves of a cross-window channel. `persistStore` calls
 * `[0]` with its listener and `[1]` with each value it writes.
 */
export type PersistenceSyncAPI = [
  subscribe: (callback: PersistenceSyncCallback) => void,
  publish: (key: string, newValue: string) => void,
]

/**
 * The `PersistenceSyncAPI` pair over one `BroadcastChannel`.
 *
 * `BroadcastChannel` does not echo a message back to the context that posted it,
 * so a write never re-enters the store that made it; `subscriber` therefore only
 * sees other windows. This replaces the channel adapter the removed
 * `@solid-primitives/storage` package provided.
 */
export function channelSync(channel: BroadcastChannel): PersistenceSyncAPI {
  return [
    (callback) => {
      channel.addEventListener("message", (event: MessageEvent<PersistenceSyncData>) => callback(event.data))
    },
    (key, newValue) => channel.postMessage({ key, newValue, timeStamp: Date.now(), url: location.href }),
  ]
}
