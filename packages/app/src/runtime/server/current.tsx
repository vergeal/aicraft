/** @jsxImportSource react */
import { useSyncExternalStore, useContext, type ReactNode } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { createSimpleContext } from "@aicraft/ui/context"
import { ServerConnection } from "./registry"
import { useGlobal, type ServerCtx } from "./runtime"
import { DialogHost } from "@aicraft/ui/context/dialog"

const context = createSimpleContext({
  name: "Server",
  init: (props: { conn: ServerConnection.Any; ctx: ServerCtx }) => {
    const conn = props.conn
    const key = ServerConnection.key(conn)
    const global = useGlobal()

    return {
      conn,
      key,
      get isLocal() {
        return props.ctx.isLocal
      },
      ctx: props.ctx,
      get health() {
        return global.servers.health[key]
      },
    }
  },
})

export const useServer = context.use

/** The current server context, or undefined outside a `ServerProvider` (the window shell above the routes). */
export const useServerOptional = () => useContext(context.context)

// Keyed by controller: while the server rejects our credentials the children unmount and `signedOut` shows instead,
// and they mount again with the controller its new credentials start.
export function ServerProvider(
  props: ParentProps<{
    conn: ServerConnection.Any
    signedOut?: ReactNode
  }>,
) {
  const global = useGlobal()
  const key = ServerConnection.key(props.conn)
  const ctx = global.serverCtx(key)

  if (ctx) {
    return (
      <context.provider conn={props.conn} ctx={ctx}>
        {/* `useData`, `useServerSDK` and `useGlobal` all resolve here, so a dialog that reads one belongs to it. */}
        <DialogHost>{props.children}</DialogHost>
      </context.provider>
    )
  }

  return <>{global.serverSignedOut(key) && props.signedOut}</>
}

/**
 * The current server's data layer.
 *
 * Every read on it is a snapshot, so a component that renders one has to be
 * told when the snapshot changed. Subscribing here is deliberately coarse: it
 * re-renders the caller on any change instead of per selected field, which is
 * what keeps the existing read sites (`data.session.get(id)`, …) working
 * unchanged. A component that reads a narrow, hot slice under streaming should
 * subscribe with `useStore` and a selector instead.
 */
export const useData = () => {
  const server = useServer()
  const data = server.ctx.data
  // `data` is a plain reader over the controller's data store, so a component that renders one has to
  // subscribe to that store to be told when the snapshot changed. Subscribing to `sync.state` only followed
  // projects, path and config: a provider or model catalog published later never reached its readers, which
  // left the model picker on the demo model while every catalog request succeeded.
  useSyncExternalStore(data.subscribe, data.getState)

  return data
}
