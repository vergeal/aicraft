/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { createPresence } from "./presence"

/**
 * Holds the last value for `minimumDuration` after it clears, so an exit
 * animation can finish before the element unmounts.
 *
 * Solid recomputed this with a derived memo and a `previous` argument; React has
 * no such argument, so the previous result is kept in a ref that the render
 * compares against, and the delayed clear is one timer in an effect.
 */
export function createAnimatedPresence<T>(
  value: T | undefined,
  element: HTMLElement | null,
  identity?: unknown,
  minimumDuration = 0,
) {
  const [held, setHeld] = useState<T | undefined>(value)
  const previous = useRef<{ identity: unknown; show: boolean; started: number; animate: boolean; value: T | undefined }>(
    undefined as never,
  )

  const same = identity === undefined || previous.current?.identity === identity
  const now = performance.now()
  const started = same && previous.current?.show ? previous.current.started : now
  const remaining = value === undefined && same && previous.current?.show ? minimumDuration - (now - started) : 0

  // Until the exit window closes, the last value stays available so the
  // animation has something to draw.
  useEffect(() => {
    if (value !== undefined) {
      setHeld(value)
      return
    }
    if (remaining <= 0) {
      setHeld(undefined)
      return
    }
    const timer = setTimeout(() => setHeld(undefined), remaining)
    return () => clearTimeout(timer)
  }, [value, remaining])

  const shown = value ?? (same ? held : undefined)
  const show = shown !== undefined || remaining > 0

  useEffect(() => {
    previous.current = {
      identity,
      show,
      started,
      animate: previous.current !== undefined && same && (previous.current.animate || previous.current.show !== show),
      value: shown,
    }
  }, [identity, show, started, same, shown])

  const animate = previous.current?.animate ?? false
  const presence = createPresence({
    show,
    element,
  })

  return {
    ...presence,
    show: () => show,
    animate: () => animate,
    value: () => shown,
  }
}
