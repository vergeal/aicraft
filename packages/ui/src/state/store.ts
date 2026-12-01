/**
 * The store factory that replaces Solid's `createStore`.
 *
 * Solid's store gave three things React has no built-in equivalent for, and
 * each one maps onto a different part of this module:
 *
 *   `produce(fn)`  — mutate a draft in place. immer does exactly this, so
 *                    `mutate` is a thin wrapper that keeps the same call site.
 *   `reconcile(x)` — replace a subtree from a server snapshot while keeping
 *                    object identity for unchanged rows. `replace` does this
 *                    explicitly and, unlike Solid, never guesses: the caller
 *                    names the merge key.
 *   `unwrap(x)`    — read the plain value out of the store for non-reactive
 *                    consumers. `snapshot` returns the state as-is.
 *
 * The store itself is a vanilla zustand store so logic modules that never
 * render can keep using it. Components subscribe through `useStore` in
 * `./use-store`, which is the one place that needs React.
 *
 * Solid's store was path-granular by default: reading `state.a.b` re-ran only
 * the consumers of `a.b`. A zustand selector is the closest match, so a
 * conversion that drops the selector is the usual cause of a whole-tree
 * re-render after this migration.
 */
import { createStore as createVanillaStore, type StoreApi } from "zustand/vanilla"
import { produce } from "immer"

export type Store<T> = StoreApi<T>

/** Creates a store whose mutations can run through immer. */
export function createStore<T extends object>(initial: T): Store<T> {
  const store = createVanillaStore<T>()(() => initial)
  return store
}

/**
 * The `produce` equivalent: mutate a draft in place.
 *
 * Kept as its own name because it reads the same at the call site as the Solid
 * code it replaces, which keeps conversion diffs small.
 */
export function mutate<T extends object>(store: Store<T>, recipe: (draft: T) => void) {
  // `replace: true` is required, not cosmetic: zustand merges by default (`Object.assign({}, state, next)`), which
  // turns a store whose state is an array into a plain object with numeric keys — after which `.filter`, `.map` and
  // `.length` are gone. `produce` always returns the whole state, so replacing is also what it means.
  store.setState(produce(store.getState(), recipe as (draft: T) => void), true)
}

/** A whole-value replacement, for the `setStore(next)` sites. */
export function setValue<T extends object>(store: Store<T>, next: T) {
  store.setState(next, true)
}

/**
 * The `reconcile` equivalent for a list row: replace `items` from a server
 * snapshot, reusing the previous object for a row whose `by` key is unchanged.
 *
 * Solid did this implicitly and kept identity even when the incoming value was
 * a fresh object. React has no such step, so it is spelled out here; skipping
 * it is what would reset scroll positions and dropdown state on refresh.
 */
export function replace<T>(previous: readonly T[], next: readonly T[], by: (item: T) => string): T[] {
  const index = new Map(previous.map((item) => [by(item), item]))
  return next.map((item) => {
    const existing = index.get(by(item))
    if (existing === undefined) return item
    // Keep identity only when every field already matches; a changed row is a
    // new object so its consumers re-render.
    return shallowEqual(existing, item) ? existing : item
  })
}

/** The `unwrap` equivalent: the plain value, safe to read outside render. */
export function snapshot<T>(store: Store<T>): T {
  return store.getState()
}

/** The state type a store carries, for annotating drafts at a call site. */
export type StoreState<T> = T extends Store<infer S> ? S : never

function shallowEqual(a: unknown, b: unknown) {
  if (Object.is(a, b)) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every((key) => Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}

/**
 * Solid's `setStore(path, object)` merge: writes the given keys into the
 * existing value and leaves the rest alone.
 *
 * The conversion needs this because a plain assignment silently drops every
 * field the caller did not mention, which is how a session's `id` or `location`
 * disappears when only `cost` was meant to change.
 */
export function merge<T extends object>(current: T | undefined, next: Partial<T>): T {
  return Object.assign({}, current, next) as T
}
