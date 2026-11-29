/** @jsxImportSource react */
/**
 * A CSS media query as a boolean.
 *
 * The render-time hook is the common case; `observeMediaQuery` covers code
 * that must react outside render (an animation loop, a one-shot measurement)
 * and is what the hook is built on.
 *
 * Both are SSR-safe: with no `matchMedia` the query reads as `false` and there
 * is nothing to subscribe to. `matchMedia` is read off `globalThis` each time
 * rather than captured at module load, so a test that installs a stub keeps
 * working — this repository's `prefers-reduced-motion` helper relies on the
 * same property.
 */
import { useEffect, useState } from "react"

function media(query: string): MediaQueryList | undefined {
  const match = globalThis.matchMedia
  if (!match) return undefined
  return match(query)
}

/** The query's current answer; false where the platform has no media queries. */
export function mediaMatches(query: string): boolean {
  return media(query)?.matches ?? false
}

/**
 * Calls `listener` whenever the query's answer changes, and returns the
 * unsubscribe. The listener is not called once for the current value: read
 * `mediaMatches` for that, so a caller can tell "changed" from "started".
 */
export function observeMediaQuery(query: string, listener: () => void): () => void {
  const query_ = media(query)
  if (!query_) return () => {}
  query_.addEventListener("change", listener)
  return () => query_.removeEventListener("change", listener)
}

/**
 * A media query as a boolean that re-renders on change.
 *
 * The initial value is read during the first render, so a mount does not flash
 * the wrong branch for one frame.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => mediaMatches(query))

  useEffect(() => {
    // The query may differ from the one the state was seeded with (a caller can
    // change it), so read once on subscribe instead of trusting the seed.
    setMatches(mediaMatches(query))
    return observeMediaQuery(query, () => setMatches(mediaMatches(query)))
  }, [query])

  return matches
}
