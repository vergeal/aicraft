/** @jsxImportSource react */
import { type ServerConnection, useServers } from "@/runtime/server/registry"

/** A server's name; menu rows that choose a server pass `hint` to add a muted "This computer" beside the current one. */
export function ServerLabel(props: { server?: ServerConnection.Any; name?: string; hint?: boolean; className?: string }) {
  const servers = useServers()
  return (
    <span data-component="server-label" className={`flex min-w-0 items-center gap-1 ${props.className ?? ""}`}>
      <bdi dir="auto" className="min-w-0 truncate">
        {props.name ?? (props.server ? servers.label(props.server) : "")}
      </bdi>
      {props.hint && props.server && servers.hint(props.server) && (
        <span data-slot="server-label-hint" className="shrink-0 whitespace-nowrap text-v2-text-text-muted">
          <span aria-hidden="true">· </span>
          {props.hint && props.server && servers.hint(props.server)}
        </span>
      )}
    </span>
  )
}
