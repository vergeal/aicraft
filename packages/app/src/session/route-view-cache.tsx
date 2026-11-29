/** @jsxImportSource react */
import { useEffect, useRef, useSyncExternalStore, type ReactElement } from "react"
import { useParams } from "react-router"

// The screen and the timeline cache were written to survive a route switch (inputs read through retained values,
// per-session keys), so a ready view is rendered once per session key and a later switch to the same session reuses
// the element instead of rebuilding the subtree.
const MAX_CACHED_SESSION_VIEWS = 16

// Cached views read this store to learn they are the selected session again, which re-arms their scroll restore. A
// view is written from the owning route after the cached DOM is in the document.
let selectedSessionKey: string | undefined
const listeners = new Set<() => void>()
export function useSelectedSessionKey() {
  return useSyncExternalStore(subscribe, () => selectedSessionKey, () => undefined)
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function setSelectedSessionKey(key: string | undefined) {
  if (key === selectedSessionKey) return
  selectedSessionKey = key
  for (const listener of listeners) listener()
}

type CachedView = {
  element: ReactElement
  /** The router params the view was created with; a detached view keeps reading the session it renders. */
  params: Readonly<Record<string, string | undefined>>
}
const views = new Map<string, CachedView>()

/**
 * The cached subtree for one session key.
 *
 * The Solid original rendered each view into a detached root so its DOM survived a route switch. React unmounts a
 * subtree to hide it, so this caches the rendered element per key and replays it on a return; the params are captured
 * when it is created so a detached tree never reads another session's route state.
 */
export function CachedSessionRouteView(props: { key: string; render: () => ReactElement }) {
  const params = useParams()
  const routeParams = useRef(params)
  routeParams.current = params
  const cached = views.get(props.key)
  if (cached) {
    views.delete(props.key)
    views.set(props.key, cached)
    return cached.element
  }

  const element = props.render()
  views.set(props.key, { element, params: { ...routeParams.current } })
  while (views.size > MAX_CACHED_SESSION_VIEWS) {
    const oldest = views.keys().next()
    if (oldest.done) break
    views.delete(oldest.value)
  }
  return element
}

/** Drops every cached view; the route calls this when no session is routed. */
export function clearCachedSessionRouteViews() {
  views.clear()
}

// A cached tree keeps its own params while it is detached; the current route's params are restored on the way back.
export function useRetainedRouteParams<T extends Readonly<Record<string, string | undefined>>>(fallback: T): T {
  const params = useParams()
  const retained = useRef<T>(fallback)
  useEffect(() => {
    retained.current = { ...params } as T
  }, [params])
  return retained.current
}
