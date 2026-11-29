/** @jsxImportSource react */
import { useMemo } from "react"
import { ServerProvider } from "@/runtime/server/current"
import { useServers } from "@/runtime/server/registry"
import { WorkspaceProvider } from "./workspace/context"
import { WorkspaceScreen } from "./workspace/screen"

/**
 * The knowledge destination owns its whole surface: a library sidebar beside a content workspace.
 * The app's global rail and titlebar stay outside this route.
 *
 * The workspace reads the current server's projects and SDK, so it brings its own `ServerProvider`
 * the same way the other module routes do; no session route sits above it to supply one.
 */
export function KnowledgeScreen() {
  const servers = useServers()
  const connection = useMemo(() => servers.list[0], [])
  return connection ? (
    <ServerProvider conn={connection}>
      <WorkspaceProvider>
        <WorkspaceScreen />
      </WorkspaceProvider>
    </ServerProvider>
  ) : (
    <div className="min-h-0 flex-1" aria-busy="true" />
  )
}
