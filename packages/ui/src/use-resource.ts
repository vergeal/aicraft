/** @jsxImportSource react */
/**
 * Async data keyed by a source value, the React counterpart of Solid's
 * `createResource`.
 *
 * Solid's resource tracked its source and refetched when it changed; React has
 * no tracking, so the source is read during render and passed to `useEffect` as
 * the dependency. That makes the equivalence exact: a new source value (by
 * identity) refetches, and the previous result stays visible while the new one
 * loads.
 *
 * The shape the call sites use is preserved:
 *
 *   const [worktrees, { refetch }] = useResource(source, fetch)
 *   worktrees.state    // "unresolved" | "pending" | "ready" | "refreshing" | "errored"
 *   worktrees.latest   // the most recent successful value
 *   worktrees.loading  // a request is in flight
 *   worktrees.error    // the current failure, if the last attempt failed
 *
 * `latest` is kept across a failed refetch on purpose: a transient failure
 * should not blank a list the reader is looking at.
 */
import { useCallback, useEffect, useRef, useState } from "react"

export type ResourceState = "unresolved" | "pending" | "ready" | "refreshing" | "errored"

export interface Resource<T> {
  /** Where the request is: no result yet, in flight, settled, or failed. */
  readonly state: ResourceState
  /** The most recent successful value, kept while a newer request runs. */
  readonly latest: T | undefined
  /** A request is in flight. */
  readonly loading: boolean
  /** The last attempt's error; cleared when a request starts. */
  readonly error: unknown
}

export interface ResourceActions {
  /** Runs the request again for the current source. */
  refetch(): void
}

/**
 * @param source - The value to fetch for. A new identity triggers a refetch;
 *   `undefined` skips the request and reports `unresolved`.
 * @param fetch - Fetches for one source value. Pass `signal` on to the request.
 */
export function useResource<S, T>(
  source: S,
  fetch: (source: S, signal: AbortSignal) => Promise<T>,
): [Resource<T>, ResourceActions] {
  const [result, setResult] = useState<Resource<T>>({
    state: source === undefined ? "unresolved" : "pending",
    latest: undefined,
    loading: source !== undefined,
    error: undefined,
  })
  // Bumped by `refetch`; part of the effect's dependency so the same source can
  // be requested again on demand.
  const [attempt, setAttempt] = useState(0)
  // The fetch closure changes every render; keeping it in a ref stops that from
  // restarting the effect, which would refetch on every keystroke elsewhere.
  const latestFetch = useRef(fetch)
  latestFetch.current = fetch

  useEffect(() => {
    if (source === undefined) {
      setResult({ state: "unresolved", latest: undefined, loading: false, error: undefined })
      return
    }

    const controller = new AbortController()
    setResult((previous) => ({
      state: previous.latest === undefined ? "pending" : "refreshing",
      latest: previous.latest,
      loading: true,
      error: undefined,
    }))

    void Promise.try(() => latestFetch.current(source, controller.signal)).then(
      (value) => {
        if (controller.signal.aborted) return
        setResult({ state: "ready", latest: value, loading: false, error: undefined })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setResult((previous) => ({
          state: "errored",
          latest: previous.latest,
          loading: false,
          error,
        }))
      },
    )

    return () => controller.abort()
  }, [source, attempt])

  const refetch = useCallback(() => setAttempt((count) => count + 1), [])
  return [result, { refetch }]
}
