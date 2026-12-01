/**
 * The React-shaped replacements for the Solid primitives the conversion left behind.
 *
 * Everything here is a hook or a plain type: Solid's owner tree, signals and
 * accessor props have React equivalents, and this module is where the ones with
 * no built-in equivalent live. A value is never wrapped in a function to keep an
 * old call site working — see docs/react-migration/architecture.md.
 */
import {
  Component as ReactComponent,
  useCallback,
  useEffect,
  useRef,
  type ComponentType,
  type ReactNode,
} from "react"

/** `ParentProps<T>` — props that may carry children. */
export type ParentProps<T = object> = T & { children?: ReactNode }

/**
 * A getter read after mount rather than during render, such as a DOM node that
 * only exists once a portal has rendered, or a provider's current locale. It is
 * not a signal: callers pass a function because the value is read lazily, not
 * because React needs one.
 */
export type Accessor<T> = () => T

/** `Component<P>` — a React function component. */
export type Component<P = object> = ComponentType<P>

/** The concrete event a native listener registered under `Type` receives. */
type EventOf<Type extends string> = Type extends keyof WindowEventMap
  ? WindowEventMap[Type]
  : Type extends keyof DocumentEventMap
    ? DocumentEventMap[Type]
    : Type extends keyof HTMLElementEventMap
      ? HTMLElementEventMap[Type]
      : Event

/**
 * Attaches a DOM listener for the lifetime of the component, re-attaching when
 * the target or the listener options change.
 *
 * The handler is read through a ref, so an inline arrow does not detach and
 * re-attach the listener on every render.
 */
export function useEventListener<Type extends string>(
  target: EventTarget | null | undefined,
  type: Type,
  listener: (event: EventOf<Type>) => void,
  options?: AddEventListenerOptions,
) {
  const latest = useRef(listener)
  latest.current = listener
  const passive = options?.passive
  const capture = options?.capture
  const once = options?.once
  useEffect(() => {
    if (!target) return
    // SAFETY: the DOM dispatches `Type`'s own event class to a listener registered under that name.
    const handler = (event: Event) => latest.current(event as EventOf<Type>)
    const init = {
      passive,
      capture,
      once,
    }
    target.addEventListener(type, handler, init)
    return () => target.removeEventListener(type, handler, init)
  }, [target, type, passive, capture, once])
}

/**
 * Observes the elements `targets()` names.
 *
 * The getter runs inside the effect, never during render, because it reads DOM
 * nodes that are attached by then. `version` re-observes when the set of
 * elements itself changes, such as a thumb that mounts into a portal later.
 */
export function useResizeObserver(
  targets: () => readonly (Element | null | undefined)[],
  callback: () => void,
  version?: unknown,
) {
  const latest = useRef(callback)
  latest.current = callback
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return
    const list = targets().filter((element): element is Element => element !== null && element !== undefined)
    if (!list.length) return
    const observer = new ResizeObserver(() => latest.current())
    list.forEach((element) => observer.observe(element))
    return () => observer.disconnect()
  }, [version])
}

/**
 * A stable callback ref.
 *
 * React calls a callback ref with `null` and the node again whenever the ref's identity changes, so an inline arrow
 * rebuilds its work — an observer, a decoration, a state write — on every render. This keeps one identity for the
 * component's lifetime, so `attach` runs once per node, from the commit where the node really mounted, and the cleanup
 * it returns runs when that node goes away.
 */
export function useElementCallback<T extends Element>(attach: (element: T) => void | (() => void)) {
  const latest = useRef(attach)
  latest.current = attach
  return useCallback((element: T | null) => {
    if (!element) return
    return latest.current(element)
  }, [])
}

/** Renders `fallback` for a subtree that throws while rendering. React has no hook form of this. */
export class ErrorBoundary extends ReactComponent<{ fallback: (error: unknown) => ReactNode; children?: ReactNode }, {
  error?: unknown
}> {
  override state: { error?: unknown } = {}

  static getDerivedStateFromError(error: unknown) {
    return {
      error,
    }
  }

  override render() {
    if (this.state.error === undefined) return this.props.children
    return this.props.fallback(this.state.error)
  }
}
