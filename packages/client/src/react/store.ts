/**
 * The store helpers this package needs.
 *
 * `@aicraft/client` is consumed by the server, the CLI and the SDK as well as by
 * the desktop client, so it must not depend on React. These three functions are
 * the whole of what the data layer needs from a store; the renderer-facing
 * helpers (selectors, cleanup) live in `@aicraft/ui/state`.
 *
 * `mutate` takes a draft recipe because that is what the Solid code this
 * replaced did (`setStore(produce(...))`). The draft's type comes from the
 * store, so call sites never annotate it.
 */
import { createStore as createVanillaStore, type StoreApi } from "zustand/vanilla"
import { produce } from "immer"

export type Store<T> = StoreApi<T>

export function createStore<T extends object>(initial: T): Store<T> {
  return createVanillaStore<T>()(() => initial)
}

/**
 * Applies an immer recipe to the current state.
 *
 * The draft is typed as the state itself rather than immer's `Draft<T>`: these
 * states are plain record trees with no `readonly` modifiers, and mapping a
 * deeply recursive transcript type through `Draft` exceeds TypeScript's
 * instantiation depth. immer still gives copy-on-write at runtime.
 */
export function mutate<T extends object>(store: Store<T>, recipe: (draft: T) => void) {
  store.setState(produce(store.getState(), recipe as never) as T)
}

/** The current state, for reads outside a render. */
export function snapshot<T>(store: Store<T>): T {
  return store.getState()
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
