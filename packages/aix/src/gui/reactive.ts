/** @jsxImportSource react */
/**
 * The SDK's reactive helpers, as React hooks.
 *
 * The Solid build wrapped each of these in an owner: `createKeyed` made a root
 * per key so a registration ended with its key, `createLatest` aborted through
 * that root, and `createVisitState` reset when the session's visit changed.
 * React has no owner tree, so each hook owns its cleanup explicitly:
 *
 * - the key's work runs inside an effect whose cleanup tears the key down, and
 *   the returned cleanup runs at the same moment;
 * - `createLatest` aborts through the same effect;
 * - `createVisitState` is ordinary state derived from the current visit.
 *
 * All three are hooks: they must be called during render, not in `setup`.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react"
import type { Accessor } from "@aicraft/ui/react"
import type { Live } from "./core.js"
import { isLiveAccessor } from "./internal.js"
import { usePlugin } from "./solid.js"

type Falsy = undefined | null | false

/**
 * What `createKeyed` and `createLatest` follow: a `Live` accessor from `ctx.use(token)`, followed through its
 * generations, or any accessor, followed by the identity of its value.
 */
export type KeyedSource = Accessor<unknown>

/**
 * What a source gives while it is active: the provider's value for a `Live` accessor; for a plain accessor, its value,
 * which is active while it is not undefined, null or false.
 */
export type KeyedValue<S> =
  S extends Accessor<Live<infer T>> ? T : S extends Accessor<infer T> ? Exclude<T, Falsy> : never

/**
 * The cleanup a keyed run may return: called when its key leaves.
 *
 * Both shapes the Solid build accepted are supported — returning a function,
 * and registering one through the callback — because plugin code in the
 * wild does both.
 */
export type KeyedRun = void | (() => void)

/**
 * Runs `fn` once per key: each active generation of a `Live` accessor, or each
 * distinct identity of a plain accessor's value. Returning a cleanup (or
 * passing one to the `onCleanup` given to `fn`) ends it when the key changes
 * or the component unmounts.
 *
 * Use it to synchronize with something outside React (the DOM, a widget, an
 * IPC subscription), never to set state from state.
 *
 * A plain accessor that builds an object, such as `{ directory, tab }`, gives a
 * new key each time it reads; pass `equals` to compare the fields that matter.
 *
 * @param source - A `Live` accessor from `ctx.use(token)`, or any accessor.
 * @param fn - Runs once per key with the source's value.
 * @param options - What runs while there is no key, and how a plain accessor's
 *   new value is compared to the previous key.
 */
export function useKeyed<S extends KeyedSource>(
  source: S,
  fn: (value: KeyedValue<S>, onCleanup: (cleanup: () => void) => void) => KeyedRun,
  options?: {
    /** Runs while the source has no key. Its cleanup ends when a key arrives. */
    readonly otherwise?: () => KeyedRun
    /**
     * Whether a plain accessor's new value is the same key as the one `fn` last
     * ran with. A `Live` accessor always keys by generation and ignores it.
     */
    readonly equals?: (previous: KeyedValue<S>, next: KeyedValue<S>) => boolean
  },
) {
  const read = source
  const live = isLiveAccessor(read)

  // The value a run keys on: the generation for a `Live`, the value itself
  // otherwise. `undefined` means "no key".
  const current = useMemo(() => {
    const value = read()
    if (live) {
      const state = value as Live<unknown>
      if (state.status !== "active") return { key: undefined as KeyedValue<S> | undefined, generation: undefined }
      return { key: state.value as KeyedValue<S>, generation: state.generation }
    }
    const plain = value as KeyedValue<S> | Falsy
    return { key: plain === undefined || plain === null || plain === false ? undefined : plain, generation: undefined }
  }, [read, live])

  const same = options?.equals
  const previousKey = useRef<KeyedValue<S> | undefined>(undefined)
  const previousGeneration = useRef<number | undefined>(undefined)

  useEffect(() => {
    const key = current.key
    const generation = current.generation

    if (key === undefined) {
      previousKey.current = undefined
      previousGeneration.current = undefined
      const cleanup = options?.otherwise?.()
      return typeof cleanup === "function" ? cleanup : undefined
    }

    // An untouched key keeps its run: identity for a plain value, generation
    // for a `Live`, or whatever `equals` decides.
    const unchanged = live
      ? previousGeneration.current === generation
      : same
        ? previousKey.current !== undefined && same(previousKey.current, key)
        : Object.is(previousKey.current, key)
    if (unchanged) return undefined

    previousKey.current = key
    previousGeneration.current = generation

    const cleanups: Array<() => void> = []
    const cleanup = fn(key, (register) => void cleanups.push(register))
    return () => {
      if (typeof cleanup === "function") cleanup()
      for (const dispose of cleanups.splice(0)) dispose()
    }
    // `key`/`generation` describe the current run; `fn` and `otherwise` are the
    // caller's closures and must not re-run the effect on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.key, current.generation])
}

/**
 * The latest result of `fetch` for the source's current value.
 *
 * A new value aborts the previous request through its signal and drops its
 * reply; so does unmounting. `latest` keeps the last result meanwhile.
 *
 * @example
 * ```ts
 * const active = useLatest(ctx.use(Pairing), (pairing, signal) => pairing.screenActive({ signal }))
 * const awake = () => active.latest ?? false
 * ```
 */
export function useLatest<S extends KeyedSource, T>(
  source: S,
  fetch: (value: KeyedValue<S>, signal: AbortSignal) => Promise<T>,
): {
  /** The last result; kept while a newer request runs. Undefined before the first. */
  readonly latest: T | undefined
  /** A request for the current value is in flight. */
  readonly loading: boolean
  /** The current request's rejection. */
  readonly error: unknown
} {
  const [state, setState] = useState<{ latest: T | undefined; loading: boolean; error: unknown }>({
    latest: undefined,
    loading: false,
    error: undefined,
  })

  useKeyed(
    source,
    (value) => {
      const controller = new AbortController()
      setState((previous) => ({ latest: previous.latest, loading: true, error: undefined }))
      void Promise.try(() => fetch(value, controller.signal)).then(
        (latest) => {
          if (!controller.signal.aborted) setState({ latest, loading: false, error: undefined })
        },
        (error: unknown) => {
          if (!controller.signal.aborted) setState((previous) => ({ latest: previous.latest, loading: false, error }))
        },
      )
      return () => controller.abort()
    },
    { otherwise: () => void setState((previous) => ({ latest: previous.latest, loading: false, error: undefined })) },
  )

  return state
}

/**
 * State that returns to `initial` on every routing visit of the current
 * session, e.g. a selection to forget when the user goes Home and back.
 *
 * The value is derived from the current visit during render, so no effect is
 * involved and the reset is visible in the same commit as the navigation.
 *
 * @param initial - The value at the start of every visit.
 * @returns The value and its setter, like `useState`.
 *
 * @example
 * ```ts
 * const [expanded, setExpanded] = useVisitState(false)
 * ```
 */
export function useVisitState<T>(initial: T) {
  const sessions = usePlugin().sessions
  const visit = sessions.current()?.visit
  const [state, setState] = useState<{ visit: object | undefined; value: T }>({
    visit: undefined,
    value: initial,
  })

  const value = state.visit !== undefined && state.visit === visit ? state.value : initial
  // The setter keeps its identity: a component that registers work in an effect keyed on this setter would
  // re-register on every render otherwise, and each re-registration notifies every other subscriber.
  const set = useCallback((next: T) => setState({ visit, value: next }), [visit])
  return [value, set] as const
}

/** Re-renders on demand, for callers that need a fresh read of a non-state value. */
export function useRerender() {
  const [, force] = useReducer((count: number) => count + 1, 0)
  return force
}
