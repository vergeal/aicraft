/** @jsxImportSource react */
import { Accessor } from "@aicraft/ui/react"
import { produce, type Draft } from "immer"
import type { SetStoreFunction } from "@/runtime/persistence/set-store"
import { Predicate } from "effect"
import type { Mutable, Persisted, SessionRef } from "@aicraft/aix/gui"
import type { BuiltinStoreFrom } from "@aicraft/aix/gui/builtin"
import { Persist, type persisted } from "@/runtime/persistence/storage"
import type { SessionStateKey } from "@/runtime/server/scope"

/** One older key persistence imports a store's value from. */
type CopyFrom = NonNullable<Exclude<Parameters<typeof persisted>[0], string>["copyFrom"]>[number]
const loads = new WeakMap<object, Promise<void>>()

/** The storage key of a plugin's store: the plugin id is its namespace. */
export function storeName(plugin: string, key: string) {
  return `plugin.${plugin}.${key}`
}

/** The key the same store of a built-in had before plugins were renamed from extensions. */
export function renamedStoreName(plugin: string, key: string) {
  return `extension.${plugin}.${key}`
}

/**
 * Imports a built-in's store value once from where it lived before the rename: the same place under
 * `renamedStoreName`. It copies instead of moving, so an older build opened on the same storage still finds the value.
 * Other plugins never stored values there.
 */
export function renamedFrom(target: { readonly storage?: string; readonly key: string }): CopyFrom {
  return {
    key: target.key,
    storage: target.storage,
    pick: (value) => value,
  }
}

/** Where `Storage.store` keeps a plugin's app-wide store, with the older keys it imports. */
export function globalStoreTarget(
  plugin: string,
  key: string,
  from: BuiltinStoreFrom | readonly BuiltinStoreFrom[] | undefined,
  builtin: boolean,
) {
  return {
    ...Persist.global(storeName(plugin, key)),
    copyFrom: [...(builtin ? [renamedFrom(Persist.global(renamedStoreName(plugin, key)))] : []), ...storeImports(from)],
  }
}

/**
 * A store's `from` in the form persistence takes, in order. For a session store, an app key holding every session's
 * state under one field imports only that session's entry.
 */
export function storeImports(
  from: BuiltinStoreFrom | readonly BuiltinStoreFrom[] | undefined,
  session?: SessionStateKey,
): CopyFrom[] {
  return [from ?? []].flat().map((item) => (session && sessionCopy(item, session)) || copySpec(item))
}
function copySpec(from: BuiltinStoreFrom): CopyFrom {
  return Predicate.isString(from)
    ? {
        key: from,
      }
    : from
}
function sessionCopy(from: BuiltinStoreFrom, session: SessionStateKey): CopyFrom | undefined {
  if (Predicate.isString(from) || !from.sessions) return
  const field = from.sessions
  return {
    key: from.key,
    storage: Persist.global(from.key).storage,
    pick: (value) => {
      const sessions = Predicate.isObject(value) ? value[field] : undefined
      return from.pick(Predicate.isObject(sessions) ? sessions[session] : undefined)
    },
  }
}

/**
 * What `Storage.store` returns: a `Persisted` whose `update` and `set` wait for load, then apply in call order.
 */
export function persistedHandle<T extends object>(input: {
  readonly store: T
  /** The persisted store's setter. */
  readonly set: SetStoreFunction<T>
  /** The storage read; undefined when storage answered synchronously. */
  readonly init: Promise<unknown> | undefined
}) {
  // Data-layer bookkeeping: callers read it from handlers, nothing renders it.
  let loaded = !input.init
  const setLoaded = (next: boolean) => {
    loaded = next
  }
  const queue: (() => void)[] = []
  const write = (apply: () => void) => {
    if (loaded) return apply()
    queue.push(apply)
  }

  // Registered after the store's own hydration on the same read, so queued changes apply over the stored value.
  const load = input.init?.then(() =>
    (() => {
      queue.splice(0).forEach((apply) => apply())
      setLoaded(true)
    })(),
  )

  // Runtime-key stores have no setup awaiter: a failed queued mutation must still report its contract error.
  void load?.catch((cause: unknown) => console.error("[plugin storage] Load or queued write failed", cause))
  const handle: Persisted<T> = {
    get value() {
      return loaded ? input.store : undefined
    },
    ready: () => loaded,
    update(mutate) {
      write(() =>
        input.set(
          produce((draft: Draft<T>) => {
            // SAFETY: an immer draft is writable recursively; schema readonly fields constrain readers, not drafts.
            const returned = mutate(draft as Mutable<T>)
            if (returned !== undefined)
              throw new Error("Persisted.update must not return a value. Use set(next) to replace the value.")
          }),
        ),
      )
    },
    set(next) {
      write(() => input.set(next))
    },
  }
  if (load) loads.set(handle, load)
  return handle
}

/** Settles once a handle from `persistedHandle` has loaded; rejects when its storage read failed. */
export function whenLoaded<T>(handle: Persisted<T>) {
  return loads.get(handle) ?? Promise.resolve()
}

/**
 * A `Persisted` over a store that opens later: `value` is undefined and `ready()` false until `store` returns one, and
 * changes made before then wait and apply in order.
 *
 * No hook: a plugin reads its stores from its setup body, from effects and from event handlers alike, and React only
 * allows a hook inside a render.
 */
export function deferredHandle<T>(store: Accessor<Persisted<T> | undefined>): Persisted<T> {
  const queue: ((current: Persisted<T>) => void)[] = []

  // Hands changes made before the store opened to it, which applies them once it has loaded. The next write is the
  // first moment the store is known to be open, so that is where the backlog lands.
  const flush = () => {
    const current = store()
    if (current && queue.length > 0) queue.splice(0).forEach((apply) => apply(current))
    return current
  }
  return {
    get value() {
      return store()?.value
    },
    ready: () => store()?.ready() ?? false,
    update(mutate) {
      const current = flush()
      if (current) return current.update(mutate)
      queue.push((opened) => opened.update(mutate))
    },
    set(next) {
      const current = flush()
      if (current) return current.set(next)
      queue.push((opened) => opened.set(next))
    },
  }
}

/**
 * A store of one session, which needs the session's location: it opens once the location is known, and again in a
 * new directory. The session is one session's ref or `MountedSession`, so it never reads another session's location.
 *
 * No hook, because a session store is also reached from `preload`, which runs outside a render. Each directory gets
 * its own store, opened on first read and kept, so going back to a directory resumes the store it already had.
 */
export function locatedHandle<T>(session: SessionRef, open: () => Persisted<T>): Persisted<T> {
  const stores = new Map<string, Persisted<T>>()
  const queue: ((current: Persisted<T>) => void)[] = []
  let shown: Persisted<T> | undefined

  const current = () => {
    const directory = session.location?.directory
    const next =
      directory === undefined
        ? undefined
        : (stores.get(directory) ??
          (() => {
            const created = open()
            stores.set(directory, created)
            return created
          })())
    // A store that replaces the previous one takes the writes made before it existed.
    if (next && next !== shown) {
      shown = next
      if (queue.length > 0) queue.splice(0).forEach((apply) => apply(next))
    }
    return next
  }

  return {
    get value() {
      return current()?.value
    },
    ready: () => current()?.ready() ?? false,
    update(mutate) {
      const store = current()
      if (store) return store.update(mutate)
      queue.push((opened) => opened.update(mutate))
    },
    set(next) {
      const store = current()
      if (store) return store.set(next)
      queue.push((opened) => opened.set(next))
    },
  }
}

/**
 * A declared session store: one handle per session, opened through `locatedHandle`. Call it under an owner: an effect
 * drops the store of a session whose tab closed.
 */
export function createSessionStore<T extends object>(input: {
  readonly open: (session: SessionRef) => Persisted<T>
  /**
   * The host's sessions. `list` holds the refs of open tabs, which follow their servers' live controllers; the ref a
   * store first opens with, such as a screen's `MountedSession`, reads its own screen's controller. `current` is the
   * routed session. Reactive.
   */
  readonly sessions: {
    list(): readonly SessionRef[]
    current(): SessionRef | undefined
  }
}) {
  const entries = new Map<
    string,
    {
      readonly handle: Persisted<T>
      readonly dispose: () => void
    }
  >()
  // Keys a tab has listed while their store was open; only these can close.
  const listed = new Set<string>()

  // Drops the stores of sessions whose tabs closed. The routed session keeps its store, and so does one no tab has
  // listed yet: a deep link or a new session routes and preloads before the titlebar adds its tab.
  // Drops the stores whose session no tab lists any more. The routed session keeps its store,
  // and so does one no tab has listed yet.
  const prune = () => {
    const keys = new Set(input.sessions.list().map((session) => session.key))
    const routed = input.sessions.current()?.key
    entries.forEach((entry, key) => {
      if (keys.has(key)) {
        listed.add(key)
        return
      }
      if (key === routed || !listed.has(key)) return
      entry.dispose()
      entries.delete(key)
      listed.delete(key)
    })
  }
  const create = (session: SessionRef) => {
    // The first ref stands in until the host lists the key, and again if its tab closes before the store drops.
    const current = () => input.sessions.list().find((item) => item.key === session.key) ?? session
    const ref: SessionRef = {
      key: session.key,
      id: session.id,
      get tab() {
        return current().tab
      },
      get server() {
        return current().server
      },
      get pending() {
        return current().pending
      },
      get location() {
        return current().location
      },
    }
    // The handle and a dispose that releases it: nothing else owns the store's lifetime.
    let dispose = () => {}
    const handle = locatedHandle(ref, () => input.open(ref))
    return {
      handle,
      dispose: () => dispose(),
    }
  }
  return {
    get(session: SessionRef) {
      const existing = entries.get(session.key)
      if (existing) return existing.handle
      const created = create(session)
      entries.set(session.key, created)

      // Listed already, it closes with its tab.
      if (input.sessions.list().some((item) => item.key === session.key)) listed.add(session.key)
      return created.handle
    },
    dispose() {
      prune()
      entries.forEach((entry) => entry.dispose())
      entries.clear()
      listed.clear()
    },
  }
}
