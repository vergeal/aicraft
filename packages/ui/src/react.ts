/**
 * The React helpers Solid's own API used to provide.
 *
 * The codemod rewrites `solid-js` imports to this module for the pieces that
 * are neither React built-ins nor the same shape there. Keeping them in one
 * place means the conversion has a single target for its output and a single
 * place to reason about the semantics.
 */
import { useEffect, useRef, type ComponentType, type ReactNode } from "react"

/** `ParentProps<T>` — props that may carry children. */
export type ParentProps<T = unknown> = T & { children?: ReactNode }

/** `Accessor<T>` — a value that is read on every render, not captured. */
export type Accessor<T> = () => T

/** `Component<P>` — a React function component. */
export type Component<P = object> = ComponentType<P>

/**
 * `onCleanup(fn)` inside a component body.
 *
 * Solid registered the cleanup with the owning computation, so it ran when the
 * component left. The React equivalent is an effect whose only job is to
 * return that cleanup; it runs on unmount because the dependency list is
 * empty. Register cleanups that must follow a specific value with
 * `useEffect(() => () => …, [value])` instead.
 */
export function useCleanup(cleanup: () => void) {
  useEffect(() => cleanup, [])
}

/**
 * `onCleanup` for a handler rather than a render body: keeps the latest
 * callback so a cleanup registered once still calls the current one.
 */
export function useCleanupRef() {
  const latest = useRef<(() => void) | undefined>(undefined)
  useEffect(
    () => () => {
      latest.current?.()
    },
    [],
  )
  return (cleanup: () => void) => {
    latest.current = cleanup
  }
}
