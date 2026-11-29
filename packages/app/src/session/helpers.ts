/** @jsxImportSource react */
import { useEffect } from "react"
import { createStore } from "@aicraft/ui/react"
export const createSizing = () => {
  const [state, setState] = createStore({
    active: false,
  })
  let t: number | undefined
  const stop = () => {
    if (t !== undefined) {
      clearTimeout(t)
      t = undefined
    }
    setState("active", false)
  }
  const start = () => {
    if (t !== undefined) {
      clearTimeout(t)
      t = undefined
    }
    setState("active", true)
  }
  useEffect(() => {
    makeEventListener(window, "pointerup", stop)
    makeEventListener(window, "pointercancel", stop)
    makeEventListener(window, "blur", stop)
  }, [])
  useEffect(() => {
    return () => {
      if (t !== undefined) clearTimeout(t)
    }
  }, [])
  return {
    active: () => state.active,
    start,
    touch() {
      start()
      t = window.setTimeout(stop, 120)
    },
  }
}
export type Sizing = ReturnType<typeof createSizing>
