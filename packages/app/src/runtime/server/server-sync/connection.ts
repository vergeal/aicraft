/** @jsxImportSource react */
import { useEffect, useRef } from "react"
import { Accessor } from "@aicraft/ui/react"
import type { ServerConnectionStatus } from "../client"
import { transitionConnectionSync, type ConnectionSyncEvent, type ConnectionSyncState } from "./machine"
/** Follows one server's connection status. A hook, so it is called from the component that owns the server. */
export function useConnectionSync(input: {
  status: Accessor<ServerConnectionStatus>
  invalidate: () => void
  connected: (info: { restart: boolean }) => void
}) {
  // Read only by `dispatch`; the effects run untracked, so their reads never re-run the status effect.
  const machine = useRef<ConnectionSyncState>({ type: "idle" })
  const latest = useRef(input)
  latest.current = input
  function dispatch(event: ConnectionSyncEvent) {
    const result = transitionConnectionSync(machine.current, event)
    machine.current = result.state
    result.effects.forEach((effect) => {
      if (effect.type === "invalidate") return latest.current.invalidate()
      latest.current.connected({
        restart: effect.restart,
      })
    })
  }
  useEffect(() => {
    dispatch({
      type: "status.changed",
      status: input.status(),
    })
  }, [input.status()])
  useEffect(() => {
    return () =>
      dispatch({
        type: "disposed",
      })
  }, [])
  function handleEvent(event: { type: string }) {
    if (event.type !== "server.connected") return
    dispatch({
      type: "handshake.received",
    })
  }
  return {
    handleEvent,
  }
}
