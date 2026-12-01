/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from "react"
import {
  createSessionResolutionState,
  transitionSessionResolution,
  type SessionResolutionEffect,
  type SessionResolutionEvent,
  type SessionResolutionState,
} from "./resolution-machine"

/** What the resolution machine reads from a session store: the cached row, and the reads that fill it. */
export type SessionStore<T> = {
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

type Event<T> = SessionResolutionEvent<T, SessionStore<T>>

/**
 * Drives the session route's resolution machine from the server's data store.
 *
 * Resolution is imperative rather than a suspending read on purpose: a read that suspends here suspends
 * the router's navigation transition, which deadlocks the URL commit. Every session tab on a server
 * shares one route instance, so the target changes in place and the machine rejects results that
 * belong to an earlier target.
 *
 * The subscription is deliberately coarse (`useData` re-renders on any change), because this route only
 * reads one session's presence, not a hot streaming slice.
 */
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
  // `data.session` is one reader for the life of the controller, so this identity is stable across
  // renders and can be an effect dependency: a replaced store really is a new target.
  const store = sessions()
  const connected = options?.connected?.() ?? true
  const children = options?.children === true
  // Cached metadata is already complete with no live connection and no child sessions to load.
  const refresh = children || !!options?.connected

  // A transition is applied to the state the machine has actually reached. A sync that settles after
  // the target moved must not overwrite the newer target with its own result.
  const stateRef = useRef(state)
  stateRef.current = state
  const childrenRef = useRef(children)
  childrenRef.current = children

  // `execute` settles a sync into the machine, and `dispatch` runs the effects; one holds the other, so
  // the forward reference goes through this slot instead of a cycle of two rebinding callbacks.
  const settleRef = useRef<((event: Event<T>) => void) | undefined>(undefined)

  const execute = useCallback((effect: SessionResolutionEffect<SessionStore<T>>) => {
    const targetStore = effect.target.scope
    const id = effect.target.sessionID
    if (effect.type === "sync.transcript") {
      void targetStore.message.sync(id).catch(() => undefined)
      void targetStore.pending.sync(id).catch(() => undefined)
      return
    }
    const settle = settleRef.current
    if (!settle) return
    void targetStore
      .sync(id, childrenRef.current ? { children: true } : undefined)
      .then(() =>
        settle({
          type: "sync.settled",
          target: effect.target,
          attempt: effect.attempt,
          session: targetStore.get(id),
        }),
      )
      .catch((error: unknown) =>
        settle({
          type: "sync.failed",
          target: effect.target,
          attempt: effect.attempt,
          error,
        }),
      )
  }, [])

  const dispatch = useCallback(
    (event: Event<T>) => {
      const result = transitionSessionResolution(stateRef.current, event)
      stateRef.current = result.state
      setState(result.state)
      result.effects.forEach(execute)
    },
    [execute],
  )
  settleRef.current = dispatch

  // Leaving the route releases its target, so a late sync result for it is ignored instead of applied.
  useEffect(() => () => dispatch({ type: "disposed" }), [dispatch])

  useEffect(() => {
    dispatch({
      type: "target.changed",
      target: sessionID ? { scope: store, sessionID } : undefined,
      cached: sessionID ? store.get(sessionID) : undefined,
      connected,
      refresh,
    })
  }, [sessionID, store, connected, refresh, dispatch])

  // The Retry on the not-found panel: a verdict from a read that raced the session's creation is not a dead end.
  const retry = useCallback(() => {
    const current = stateRef.current
    if (current.status === "idle") return
    dispatch({ type: "retry", target: current.target })
  }, [dispatch])

  return { state, retry }
}
