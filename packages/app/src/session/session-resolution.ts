/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import {
  createSessionResolutionState,
  transitionSessionResolution,
  type SessionResolutionEffect,
  type SessionResolutionEvent,
  type SessionResolutionState,
} from "./resolution-machine"

type SessionStore<T> = {
  get: (id: string) => T | undefined
  sync: (
    id: string,
    options?: {
      children?: boolean
    },
  ) => Promise<void>
  message: {
    sync: (id: string) => Promise<void>
  }
  pending: {
    sync: (id: string) => Promise<void>
  }
}

// Drives the session route's resolution machine (resolution-machine.ts) from the data store.
// All session tabs on a server share one route instance, so the target session ID changes in
// place; each change is a new target for the machine, which rejects results from earlier ones.
// Resolution is imperative rather than a suspending read on purpose: a read that suspends here
// would suspend the router's navigation transition, which deadlocks the URL commit and
// double-mounts the session header portals from the transition's shadow render.
export function useSessionResolution<T>(
  sessionID: string | undefined,
  sessions: () => SessionStore<T>,
  options?: {
    children?: boolean
    connected?: () => boolean
  },
) {
  const [state, setState] = useState<SessionResolutionState<T, SessionStore<T>>>(() =>
    createSessionResolutionState<T, SessionStore<T>>(),
  )
  const current = useRef(state)
  current.current = state
  const connected = options?.connected?.() ?? true
  // Without a live connection or child sessions to load, cached metadata is already complete.
  const refresh = !!options?.children || !!options?.connected
  const latest = useRef({ options, refresh, connected })
  latest.current = { options, refresh, connected }

  const run = (effect: SessionResolutionEffect<SessionStore<T>>) => {
    const store = effect.target.scope
    const id = effect.target.sessionID
    if (effect.type === "sync.transcript") {
      void store.message.sync(id).catch(() => undefined)
      void store.pending.sync(id).catch(() => undefined)
      return
    }
    store
      .sync(
        id,
        latest.current.options?.children
          ? {
              children: true,
            }
          : undefined,
      )
      .then(() =>
        dispatch({
          type: "sync.settled",
          target: effect.target,
          attempt: effect.attempt,
          session: store.get(id),
        }),
      )
      .catch((error) =>
        dispatch({
          type: "sync.failed",
          target: effect.target,
          attempt: effect.attempt,
          error,
        }),
      )
  }
  const dispatch = (event: SessionResolutionEvent<T, SessionStore<T>>) => {
    const result = transitionSessionResolution(current.current, event)
    current.current = result.state
    setState(result.state)
    result.effects.forEach(run)
  }

  useEffect(
    () => () =>
      dispatch({
        type: "disposed",
      }),
    [],
  )

  useEffect(() => {
    if (!sessionID) {
      dispatch({
        type: "target.changed",
        target: undefined,
        cached: undefined,
        connected: false,
        refresh,
      })
      return
    }
    const store = sessions()
    const target = {
      scope: store,
      sessionID,
    }
    dispatch({
      type: "target.changed",
      target,
      cached: store.get(sessionID),
      connected,
      refresh,
    })
  }, [sessionID, connected, refresh])

  return {
    state,
    // The panel's Retry: the machine re-reads a session it had judged not-found with a new attempt, so a verdict from a
    // read that raced the session's creation is not a dead end.
    retry: () => {
      const value = current.current
      if (value.status === "idle") return
      dispatch({
        type: "retry",
        target: value.target,
      })
    },
  }
}
