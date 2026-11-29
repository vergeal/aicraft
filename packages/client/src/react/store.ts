/** @jsxImportSource react */
/**
 * The store helpers this package needs.
 *
 * `@aicraft/ui` carries the same three helpers, but the client cannot depend on
 * it (ui depends on client), so the small amount of logic lives here as well.
 */
import { useEffect } from "react"
import { createStore as createVanillaStore, type StoreApi } from "zustand/vanilla"
import { produce } from "immer"

export type Store<T> = StoreApi<T>

export function createStore<T extends object>(initial: T): Store<T> {
  return createVanillaStore<T>()(() => initial)
}

export function mutate<T extends object>(store: Store<T>, recipe: (draft: T) => void) {
  store.setState(produce(store.getState(), recipe as (draft: T) => void))
}

export function snapshot<T>(store: Store<T>): T {
  return store.getState()
}

/** A cleanup for the sites that registered one through `onCleanup`. */
export function useCleanup(cleanup: () => void) {
  useEffect(() => cleanup, [])
}
