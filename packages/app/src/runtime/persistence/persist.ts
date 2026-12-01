/** @jsxImportSource react */
import { setValue, type Store } from "@aicraft/ui/state"
import {
  createPersistStoreState,
  isPersistReady,
  needsPersistFlush,
  transitionPersistStore,
  type PersistStoreEffect,
  type PersistStoreEvent,
  type PersistStoreState,
} from "./persist-machine"
import type { AsyncStorage, PersistenceSyncAPI, SyncStorage } from "./driver"
import type { SetStoreFunction } from "./set-store"

const persistSaveDelay = 100

const pending = new Set<() => void>()

const EDITED: PersistStoreEvent = Object.freeze({
  type: "edited",
  baseline: undefined,
})

/** Serialize and write every store with unsaved changes now. */
export function flushPersisted() {
  for (const save of [...pending]) save()
}

// Covers synchronous web storage. Desktop registers its own pagehide handling earlier than this
// module loads, so its shutdown path calls flushPersisted() itself before flushing namespaces.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPersisted()
  })
  window.addEventListener("pagehide", flushPersisted)
}

/**
 * A store whose serialized form is written to storage on a schedule instead of
 * on every setter call. The setter only marks the store dirty; serialization
 * happens once per save window and when the page hides. Mirrors VS Code's
 * Memento. The lifecycle is the pure machine in persist-machine.ts; this driver
 * owns the timer, storage calls and broadcasts.
 *
 * Every subscription this opens is released by `dispose`, which the caller
 * owns: React has no owner tree to close them implicitly.
 */
export function persistStore<T extends object>(input: {
  store: Store<T>
  setStore: SetStoreFunction<T>
  name: string
  /** A sync `setItem` that returns `false`, or an async one that rejects, marks the write failed. */
  storage: SyncStorage | AsyncStorage
  serialize: (value: T) => string
  deserialize: (raw: string) => T
  sync?: PersistenceSyncAPI
  delay?: number
  /** Replaces `storage.setItem` for stores whose storage can take the value itself; rejects when it fails. */
  write?: (value: T, serialized: string) => Promise<void>
}) {
  const delay = input.delay ?? persistSaveDelay
  const init = input.storage.getItem(input.name)

  const initial = createPersistStoreState(
    init instanceof Promise
      ? {
          async: true,
        }
      : {
          raw: init,
        },
  )

  // The store is external, so the lifecycle state is a module-level value rather
  // than a React state: `ready` reads it live, and a future subscription can
  // observe it through `subscribe`.
  let persistState: PersistStoreState = initial.state
  let disposed = false
  const listeners = new Set<() => void>()

  const setPersistState = (next: PersistStoreState) => {
    if (next === persistState) return
    persistState = next
    listeners.forEach((listener) => listener())
  }

  let timer: ReturnType<typeof setTimeout> | undefined

  const stopSave = () => {
    clearTimeout(timer)
    timer = undefined
    pending.delete(flush)
  }

  const dispatch = (event: PersistStoreEvent) => {
    if (disposed) return
    const prev = persistState
    const next = transitionPersistStore(prev, event)

    if (next.state === prev && next.effects.length === 0) return

    // The state is set before effects run so a write that fails synchronously transitions from it.
    setPersistState(next.state)
    next.effects.forEach(run)
  }

  // The store held this when the load started; it is the baseline of the first edit made while loading.
  // Written only here and after a hydrate, so the subscription below never serializes per change.
  let loadingBaseline = input.serialize(input.store.getState())
  let hydrating = false

  const run = (effect: PersistStoreEffect) => {
    if (effect.type === "hydrate") {
      hydrating = true
      setValue(input.store, input.deserialize(effect.raw))
      hydrating = false
      loadingBaseline = input.serialize(input.store.getState())

      return
    }

    if (effect.type === "schedule-save") {
      pending.add(flush)
      timer ??= setTimeout(flush, delay)

      return
    }

    input.sync?.[1](input.name, effect.serialized)

    const failed = () =>
      dispatch({
        type: "write.failed",
        attempted: effect.serialized,
        fallback: effect.fallback,
      })

    // A sync localStorage view returns `false` when the value could not be stored.
    const result: unknown = input.write
      ? input.write(input.store.getState(), effect.serialized)
      : input.storage.setItem(input.name, effect.serialized)

    if (result === false) return failed()

    if (result instanceof Promise) {
      result.catch((error) => {
        console.error(`[persistence] write failed for ${input.name}`, error)
        failed()
      })
    }
  }

  const flush = () => {
    stopSave()

    if (!needsPersistFlush(persistState)) return
    dispatch({
      type: "flushed",
      serialized: input.serialize(input.store.getState()),
    })
  }

  // Every write marks the store dirty, whether it goes through the setter below or straight to the store
  // (`mutate` on the live view). Marking only through `setStore` silently dropped those edits on reload.
  const unsubscribe = input.store.subscribe(() => {
    // A hydrate is the load itself, not an edit; its serialized form is recorded as the new baseline.
    if (hydrating) return
    dispatch(
      persistState.status === "hydrating" && !persistState.edit
        ? {
            type: "edited",
            baseline: loadingBaseline,
          }
        : EDITED,
    )
  })

  initial.effects.forEach(run)

  if (init instanceof Promise) {
    void init.then(
      (raw) =>
        dispatch({
          type: "init.resolved",
          raw,
        }),
      () =>
        dispatch({
          type: "init.failed",
        }),
    )
  }

  input.sync?.[0]((data) => {
    if (data.key !== input.name || (data.url ?? location.href) !== location.href) return

    if (!data.newValue) return
    dispatch({
      type: "remote.received",
      raw: data.newValue,
    })
  })

  return {
    setStore: input.setStore,
    init,
    flush,
    subscribe(listener: () => void) {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    /** Flushes an unsaved edit, then stops the timer and every subscription this store opened. */
    dispose() {
      const serialized = needsPersistFlush(persistState) ? input.serialize(input.store.getState()) : undefined
      unsubscribe()
      stopSave()
      dispatch({
        type: "disposed",
        serialized,
      })
      disposed = true
      listeners.clear()
    },
    /** The lifecycle phase. Read through the `ready` accessor below. */
    get state() {
      return persistState
    },
    /** True once the stored value has been applied or the load settled. */
    get ready() {
      return isPersistReady(persistState)
    },
  }
}
