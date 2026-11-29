/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from "react"

/**
 * Whether a drag over a resize handle is in progress. A pointer that stops reporting, or the window losing focus,
 * ends it, so a handle cannot stay "being dragged" after the gesture is over.
 */
export const useSizing = () => {
  const [active, setActive] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const clear = useCallback(() => {
    if (timer.current === undefined) return
    clearTimeout(timer.current)
    timer.current = undefined
  }, [])
  const stop = useCallback(() => {
    clear()
    setActive(false)
  }, [clear])
  const start = useCallback(() => {
    clear()
    setActive(true)
  }, [clear])
  useEffect(() => {
    window.addEventListener("pointerup", stop)
    window.addEventListener("pointercancel", stop)
    window.addEventListener("blur", stop)
    return () => {
      window.removeEventListener("pointerup", stop)
      window.removeEventListener("pointercancel", stop)
      window.removeEventListener("blur", stop)
    }
  }, [stop])
  useEffect(() => clear, [clear])
  const touch = useCallback(() => {
    start()
    timer.current = window.setTimeout(stop, 120)
  }, [start, stop])
  return {
    active: () => active,
    start,
    touch,
  }
}
export type Sizing = ReturnType<typeof useSizing>
