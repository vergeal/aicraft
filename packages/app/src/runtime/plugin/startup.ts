/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import type { Bridge } from "@aicraft/aix/gui/host"
import {
  createStartupGateState,
  transitionStartupGate,
  type StartupGateEffect,
  type StartupGateEvent,
  type StartupGateTimer,
} from "./machine"

// How long the window waits for each phase before it shows anyway. Servers wait longest: listing WSL distributions
// can take many seconds.
const timeouts: Record<StartupGateTimer, number> = {
  preferences: 5_000,
  activation: 10_000,
  servers: 20_000,
}

/**
 * Runs the startup gate for the owner's lifetime: asks main for the enable settings, keeps them current as main pushes
 * changes, and runs the gate's timers. Callers report what the gate waits for through `dispatch`.
 */
export function createStartupGate(input: {
  readonly bridge: Bridge | undefined
  /** The plugins activation waits for. */
  readonly plugins: readonly string[]
  /** Startup also waits for the contributed servers. */
  readonly servers: boolean
}) {
  const bridge = input.bridge
  const initial = createStartupGateState({
    bridge: !!bridge,
    preload: !!bridge?.manager.initial,
    plugins: input.plugins,
    servers: input.servers,
  })
  const [state, setState] = useState(initial.state)
  // Transitions read the newest state: the gate's replies, pushes and timers outlive the render they started in, and
  // a stale snapshot would drop what arrived while they were in flight.
  const latest = useRef(state)
  latest.current = state
  // The queue, the timers and the disposal flag belong to the owner, not to a render: Solid ran this body once, so
  // they were effectively per-owner values, and recreating them per render leaked every timer started after the first
  // one (the unmount cleanup only cleared the first render's set).
  const owned = useRef<{
    /** The running phase timer; there is at most one. */
    timers: Set<ReturnType<typeof setTimeout>>
    /** Events a transition's own state change raises (a plugin settling as the gate opens) wait behind its effects. */
    queue: StartupGateEvent[]
    /** Replies and timers that land after the owner is gone change nothing. */
    disposed: boolean
  } | undefined>(undefined)
  if (!owned.current) owned.current = { timers: new Set(), queue: [], disposed: false }
  const { timers, queue } = owned.current
  const lifetime = owned.current
  const drain = () => {
    const event = queue[0]
    if (!event) return
    const next = transitionStartupGate(latest.current, event)
    latest.current = next.state
    setState(next.state)
    next.effects.forEach(run)
    queue.shift()
    drain()
  }
  const dispatch = (event: StartupGateEvent) => {
    if (lifetime.disposed) return
    queue.push(event)
    if (queue.length === 1) drain()
  }
  const run = (effect: StartupGateEffect) => {
    if (effect.type === "preload.read")
      return void bridge?.manager.initial?.then(
        (rows) =>
          dispatch(
            rows
              ? {
                  type: "preload.resolved",
                  rows,
                }
              : {
                  type: "preload.unavailable",
                },
          ),
        () =>
          dispatch({
            type: "preload.unavailable",
          }),
      )
    if (effect.type === "list.fetch")
      return void Promise.try(() => bridge?.manager.list() ?? []).then(
        (list) =>
          dispatch({
            type: "list.resolved",
            list,
          }),
        (cause: unknown) => {
          console.error("[plugin] failed to load installed plugin list", cause)
          dispatch({
            type: "list.failed",
            error: cause instanceof Error ? cause.message : String(cause),
          })
        },
      )
    stopTimers()
    if (effect.type === "timer.start")
      timers.add(
        setTimeout(
          () =>
            dispatch({
              type: "timeout",
              timer: effect.timer,
            }),
          timeouts[effect.timer],
        ),
      )
  }
  const stopTimers = () => {
    timers.forEach(clearTimeout)
    timers.clear()
  }
  useEffect(() => {
    if (!bridge) return
    return bridge.on((message) => {
      if (message.type === "installed")
        dispatch({
          type: "installed.pushed",
          list: message.list,
        })
    })
    // `bridge` is the window's side of main and never changes for one mount.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    return () => {
      lifetime.disposed = true
      stopTimers()
      queue.length = 0
    }
  }, [])
  // The initial effects run once for the instance this hook owns. Re-running them on each render re-issues the
  // preload and list queries, whose answers dispatch again, and the gate never settles.
  const started = useRef(initial)
  useEffect(() => {
    started.current.effects.forEach(run)
    // `run` closes over this render's queue and timers; the initial effects belong to the first one.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return {
    state,
    dispatch,
  }
}
