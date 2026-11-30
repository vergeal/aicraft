/** @jsxImportSource react */
import { useContext, useSyncExternalStore, type ReactNode } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { createSimpleContext } from "@aicraft/ui/context"
import { ServerConnection } from "./registry"
import { useGlobal, type ServerCtx } from "./runtime"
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
        {props.children}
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
  useSyncExternalStore(data.subscribe, data.getState, data.getState)
  return data
}
