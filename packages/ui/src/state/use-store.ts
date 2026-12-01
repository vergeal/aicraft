/**
 * Subscribing to a `Store` from a component.
 *
 * `useStore(store, selector)` is the React counterpart of reading a Solid
 * store inside a memo or effect: the selector narrows the subscription to the
 * values the caller actually reads, so unrelated updates do not re-render it.
 *
 * The third argument compares a freshly computed selection with the previous
 * one. It matters because a selector that builds an object or an array returns
 * a new reference on every store write; without the comparison
 * `useSyncExternalStore` sees a changed snapshot and renders every time. Pass
 * `shallow` for those selectors.
 */
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react"
import type { Store } from "./store"

/**
 * The selection handed out last time. React keeps it across renders so a
 * selector rebuilt on every render still compares against the previous result
 * instead of forcing a render, which is the same cache
 * `useSyncExternalStoreWithSelector` keeps.
 */
type Selection<U> = { hasValue: false } | { hasValue: true; value: U }

export function useStore<T, U>(
  store: Store<T>,
  selector: (state: T) => U,
  isEqual: (a: U, b: U) => boolean = Object.is,
): U {
  const selected = useRef<Selection<U>>({ hasValue: false })

  const [getSelection, getServerSelection] = useMemo(() => {
    let hasMemo = false
    let memoizedSnapshot: T
    let memoizedSelection: U

    const select = (nextSnapshot: T): U => {
      if (!hasMemo) {
        hasMemo = true
        memoizedSnapshot = nextSnapshot

        const nextSelection = selector(nextSnapshot)
        const previous = selected.current

        if (previous.hasValue && isEqual(previous.value, nextSelection)) {
          memoizedSelection = previous.value

          return previous.value
        }

        memoizedSelection = nextSelection

        return nextSelection
      }

      if (Object.is(memoizedSnapshot, nextSnapshot)) return memoizedSelection

      const nextSelection = selector(nextSnapshot)

      if (isEqual(memoizedSelection, nextSelection)) {
        memoizedSnapshot = nextSnapshot

        return memoizedSelection
      }

      memoizedSnapshot = nextSnapshot
      memoizedSelection = nextSelection

      return nextSelection
    }

    return [() => select(store.getState()), () => select(store.getState())] as const
  }, [store, selector, isEqual])

  const value = useSyncExternalStore(store.subscribe, getSelection, getServerSelection)

  useEffect(() => {
    selected.current = { hasValue: true, value }
  }, [selected, value])

  return value
}

/** The whole state, for components that read most of it. */
export function useStoreValue<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState)
}

/**
 * A store created once for a component.
 *
 * Component bodies run on every render, so a bare `createStore(...)` there replaces the store — and its state — each
 * time. This is the React form of Solid's "the body runs once": measurement, focus, menu and selection state that a
 * re-render must not reset.
 */
export function useStoreOnce<T extends object>(create: () => Store<T>): Store<T> {
  const owned = useRef<Store<T> | undefined>(undefined)

  if (!owned.current) owned.current = create()

  return owned.current
}

/** Reference equality over one level, for selectors that build a small object. */
export function shallow<U extends object>(a: U, b: U): boolean {
  if (Object.is(a, b)) return true

  const aKeys = Object.keys(a)

  if (aKeys.length !== Object.keys(b).length) return false

  // SAFETY: `Object.keys(a)` returns a's own enumerable keys, so each of them is a property both values carry.
  return aKeys.every((key) => Object.is(a[key as keyof U], b[key as keyof U]))
}
