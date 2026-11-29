/** @jsxImportSource react */
import { useEffect } from "react"
import { Accessor } from "@aicraft/ui/react"
import type { ServerConnectionStatus } from "../client"
import { transitionConnectionSync, type ConnectionSyncEvent, type ConnectionSyncState } from "./machine"
export function createConnectionSync(input: {
  status: Accessor<ServerConnectionStatus>
  invalidate: () => void
  connected: (info: { restart: boolean }) => void
}) {
  // Read only by `dispatch`; the effects run untracked, so their reads never re-run the status effect.
  let connection: ConnectionSyncState = {
    type: "idle",
  }
  function dispatch(event: ConnectionSyncEvent) {
    const result = transitionConnectionSync(connection, event)
    connection = result.state
    result.effects.forEach((effect) => {
      if (effect.type === "invalidate") return input.invalidate()
      input.connected({
        restart: effect.restart,
      })
    })
  }
  useEffect(() => {
    const status = input.status()
    ;(() =>
      dispatch({
        type: "status.changed",
        status,
      }))()
  }, [])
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
