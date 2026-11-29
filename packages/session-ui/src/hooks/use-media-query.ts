/** @jsxImportSource react */
import { useEffect, useState } from "react"

/**
 * A media query as a boolean, following the window as it changes.
 *
 * The UI package used to export this, but a media query is a browser reading rather than a component contract, so each
 * rendering surface owns the few it needs. The first render reads the window synchronously, so a narrow window never
 * paints one frame at the desktop layout.
 */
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
