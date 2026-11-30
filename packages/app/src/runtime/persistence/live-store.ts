/**
 * A live view of a store: reading a field reaches `getState()` at that moment.
 *
 * The conversion left two ways to read one store and a codebase that cannot tell
 * them apart. Solid's store was both a value and a dependency, so `store.field`
 * was current *and* tracked. Zustand splits those jobs, and this object is the
 * value half:
 *
 * - every property read returns what the store holds now, never the snapshot
 *   taken when a provider rendered;
 * - the store's own methods (`getState`, `setState`, `subscribe`) pass through,
 *   so `mutate(view, recipe)` and `view.field` are two reads of one state rather
 *   than two objects that can drift apart.
 *
 * Reading a field here does **not** subscribe. A component that renders store
 * data subscribes through `useStore(store, selector)`; see the note on
 * `persisted()` for why that is the reader's job.
 *
 * Module-level state that never renders does not need this at all — it reads
 * `store.getState()` directly.
 */
import type { Store } from "@aicraft/ui/state"

export function liveStore<T extends object>(store: Store<T>): T & Store<T> {
  return new Proxy({} as T & Store<T>, {
    get: (_, key) => {
      if (key === "getState") return store.getState
      if (key === "setState") return store.setState
      if (key === "getInitialState") return store.getInitialState
      if (key === "subscribe") return store.subscribe
      return store.getState()[key as keyof T]
    },
    has: (_, key) => key in store.getState() || key in store,
    ownKeys: () => Reflect.ownKeys(store.getState()),
    getOwnPropertyDescriptor: (_, key) => ({
      value: store.getState()[key as keyof T],
      enumerable: true,
      configurable: true,
    }),
    set: (_, key, value) => {
      // Replace the whole state: a merge would corrupt a store whose state is an array.
      const current = store.getState()
      store.setState(Array.isArray(current) ? value : ({ ...current, [key]: value } as T), true)
      return true
    },
  })
}
