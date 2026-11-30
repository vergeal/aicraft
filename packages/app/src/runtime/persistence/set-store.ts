/**
 * Solid's `SetStoreFunction` semantics, over the plain store this repository now uses.
 *
 * `persisted()` hands every caller a setter whose call shapes are path-based: a
 * key, a nested key, an array index, a predicate over array rows, or a whole
 * value. Around forty call sites across the app depend on that surface, so the
 * conversion keeps it rather than rewriting each one into an immer recipe.
 *
 * Every write produces the next value and stores it whole. The store is
 * external (see `@aicraft/ui/state`), so this module has no React dependency and
 * runs from module-level code as well as from components.
 */
import { useState } from "react"
import type { Store } from "@aicraft/ui/state"

/**
 * Sets a value at a path, or replaces the value when no path is given.
 *
 * The last argument is always the value; an argument that is a function is
 * called with the value it replaces, which is what lets an immer producer
 * (`produce(recipe)`) pass as a value. Paths may be any depth, matching the
 * `setStore("sessionView", session, "closed", entries)` form the app uses.
 */
export interface SetStoreFunction<T> {
  /**
   * A predicate over the rows of an array store, plus the value to write on
   * every row it matches.
   */
  (predicate: (item: T extends readonly (infer Item)[] ? Item : never, index: number) => boolean, value: unknown): void
  /** A whole value, or an updater receiving the previous one. */
  (value: Partial<T> | ((previous: T) => T)): void
  /** One key: a value, or an updater receiving the previous one. */
  <K extends keyof T>(key: K, value: T[K] | ((previous: T[K]) => T[K])): void
  /**
   * A nested path whose last argument is the value or an updater.
   *
   * Deeper paths follow `rest`, and only the last argument is checked: a path
   * four levels in cannot name its leaf's type through two type parameters.
   */
  <K extends keyof T, N extends keyof T[K]>(
    key: K,
    nested: N,
    value: T[K][N] | ((previous: T[K][N]) => T[K][N]),
    ...rest: unknown[]
  ): void
  /** A deeper path, or an array index, whose leaf type the parameters above cannot express. */
  (key: keyof T, ...rest: unknown[]): void
}

/** Writes `next` into an external store and returns the setter callers use. */
export function createSetStore<T extends object>(store: Store<T>): SetStoreFunction<T> {
  const set = ((...args: unknown[]) => {
    store.setState(applySetStore(store.getState(), args), true)
  }) as SetStoreFunction<T>
  return set
}

/**
 * The next value for one setter call.
 *
 * Path writes clone only the spine they touch, so an untouched branch keeps its
 * identity — the reference equality that row consumers rely on after the
 * migration.
 */
export function applySetStore<T extends object>(state: T, args: unknown[]): T {
  if (args.length === 0) return state
  if (args.length === 1) return replace(state, args[0]) as T

  const value = args.at(-1)
  const path = args.slice(0, -1)

  if (typeof path[0] === "function" && Array.isArray(state)) {
    const predicate = path[0] as (item: unknown, index: number) => boolean
    return state.map((item, index) => (predicate(item, index) ? (replace(item, value) as typeof item) : item)) as T
  }

  return setAt(state, path, value) as T
}

function setAt(node: unknown, path: readonly unknown[], value: unknown): unknown {
  if (path.length === 0) return replace(node, value)
  const head = path[0] as string | number
  if (Array.isArray(node)) {
    const clone = [...node]
    clone[Number(head)] = setAt(clone[Number(head)], path.slice(1), value)
    return clone
  }
  const clone: Record<string, unknown> = { ...(node as Record<string, unknown> | undefined) }
  clone[String(head)] = setAt(clone[String(head)], path.slice(1), value)
  return clone
}

/** A value replaces what it meets; a function receives it. An object merges into an object. */
function replace(previous: unknown, value: unknown) {
  if (typeof value === "function") return (value as (previous: unknown) => unknown)(previous)
  if (isMergeable(previous) && isMergeable(value)) return { ...previous, ...value }
  return value
}

function isMergeable(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * A `useState` for objects that keeps Solid's path-call shapes.
 *
 * `setState("field", value)`, `setState("a", "b", v)` and
 * `setState("field", previous => next)` are how roughly seventy-five call sites
 * written against Solid's store still write; a bare `useState` setter takes a
 * whole value, so it would replace the object and drop every other field.
 * This binds the same `applySetStore` used for the external store to React's
 * own state, so those writes stay correct.
 */
export function useStoreState<T extends object>(initial: T | (() => T)) {
  const [state, setState] = useState<T>(initial)
  const set = ((...args: unknown[]) => {
    setState(previous => applySetStore(previous, args))
  }) as SetStoreFunction<T>
  return [state, set] as const
}
