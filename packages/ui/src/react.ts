/**
 * The React helpers Solid's own API used to provide.
 *
 * The codemod rewrites `solid-js` imports to this module for the pieces that
 * are neither React built-ins nor the same shape there. Keeping them in one
 * place means the conversion has a single target for its output and a single
 * place to reason about the semantics.
 */
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react"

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
/** Attaches a DOM listener for the lifetime of the component, re-attaching when the target changes. */
export function useEventListener<T extends EventTarget>(
  target: T | null | undefined,
  type: string,
  listener: (event: Event) => void,
  options?: AddEventListenerOptions,
) {
  useEffect(() => {
    if (!target) return
    target.addEventListener(type, listener, options)
    return () => target.removeEventListener(type, listener, options)
  }, [target, type, listener, options])
}

/** Observes the size of one or more elements. */
export function useResizeObserver(
  target: Element | readonly (Element | null | undefined)[] | null | undefined,
  callback: () => void,
) {
  useEffect(() => {
    const list = (Array.isArray(target) ? target : [target]).filter((item): item is Element => !!item)
    if (!list.length || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => callback())
    list.forEach((element) => observer.observe(element))
    return () => observer.disconnect()
  }, [target, callback])
}

/** A media query as a boolean. */
export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const sync = () => setMatches(list.matches)
    sync()
    list.addEventListener("change", sync)
    return () => list.removeEventListener("change", sync)
  }, [query])
  return matches
}
