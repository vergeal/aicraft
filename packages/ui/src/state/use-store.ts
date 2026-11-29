/**
 * Subscribing to a `Store` from a component.
 *
 * `useStore(store, selector)` is the React counterpart of reading a Solid
 * store inside a memo or effect: the selector narrows the subscription to the
 * values the caller actually reads, so unrelated updates do not re-render it.
 *
 * Pass a stable selector (a module-level function or `useCallback`) when the
 * selection derives a new object; an inline selector that builds an object on
 * every call re-renders on every store change. When the derived value is
 * genuinely new each time, compare with `shallow` so only real changes
 * subscribe.
 */
import { useSyncExternalStore } from "react"
import type { Store } from "./store"

export function useStore<T, U>(store: Store<T>, selector: (state: T) => U): U {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState()),
  )
}

/** The whole state, for components that read most of it. */
export function useStoreValue<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState)
}

/** Reference equality over one level, for selectors that build a small object. */
export function shallow<U extends object>(next: U, previous: U | undefined) {
  if (previous === undefined) return false
  const nextKeys = Object.keys(next)
  if (nextKeys.length !== Object.keys(previous).length) return false
  return nextKeys.every((key) => Object.is(next[key as keyof U], previous[key as keyof U]))
}
