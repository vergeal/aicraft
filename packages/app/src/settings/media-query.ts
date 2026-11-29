/** @jsxImportSource react */
import { useSyncExternalStore } from "react"

/**
 * A media query as a boolean.
 *
 * The UI package dropped its `useMediaQuery` in the React conversion, but the
 * settings pages and Home still need one breakpoint each. This is the smallest
 * correct reading: the browser owns the value, so it is read through
 * `useSyncExternalStore` rather than mirrored into component state.
 */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query)
      list.addEventListener("change", notify)
      return () => list.removeEventListener("change", notify)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}
