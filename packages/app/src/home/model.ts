/** @jsxImportSource react */
import { useGlobal, useServerCtx } from "@/runtime/server/runtime"
import { type HomeProjectSelection, useLayout } from "@/shell/state/layout"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { isServerFailed } from "@/runtime/server/health-machine"
import { createProjectSessionActions } from "@/shell/tabs/project-sessions"
import { toggleHomeProjectSelection } from "@/shell/layout/helpers"
import { useEffect } from "react"
import { pathKey } from "@/workspaces/path-key"
import { addProjects } from "./projects/add"
export function createHomeController() {
  const layout = useLayout()
  const global = useGlobal()
  const servers = useServers()
  const sessions = createProjectSessionActions()
  const selection = layout.home.selection
  // Both derived every render: the server list and the project list arrive after the first one, and a frozen copy
  // left Home bound to the first render's empty values.
  const focusedServer =
    servers.visible.find((conn) => ServerConnection.key(conn) === selection.server) ?? servers.visible[0]
  const focusedServerCtx = useServerCtx(() => focusedServer)
  const focusedSync = () => focusedServerCtx()?.sync
  // Home lists the server's projects this client has used.
  const projects = focusedServerCtx()?.projects.used ?? []
  // Stable dependencies for the selection effects further down: the server list and a server's project list are
  // fresh arrays on every pass, so the effects key on the identities they actually read.
  const serverKey = servers.visible.map((conn) => ServerConnection.key(conn)).join("\n")
  // Both derived every render: `projects` is a fresh array on each pass and `focusedServerCtx()` is a live read, so
  // a memo here never hit and could freeze the last-used project behind a stale dependency list.
  const selectedProject = projects.find((project) => project.worktree === selection.directory)
  const newSessionProject = selectedProject ?? focusedServerCtx()?.projects.last() ?? projects[0]
  const projectKey = projects.map((project) => project.worktree).join("\n")
  // Re-run when the server list or the selection changes: the persisted server list arrives after the first render,
  // so an empty dependency list corrected the selection against a list that was still empty, and a server removed
  // later left the selection pointing at nothing.
  useEffect(() => {
    const list = servers.visible
    if (list.some((conn) => ServerConnection.key(conn) === selection.server)) return
    const conn = list[0]
    if (conn)
      setSelection({
        server: ServerConnection.key(conn),
      })
  }, [serverKey, selection.server])
  useEffect(() => {
    const ctx = focusedServerCtx()
    const id = selectedProject?.id
    if (!ctx || !id || ctx.sdk.connection.status() !== "connected") return
    // Selecting a project is the demand for its worktree inventory: the session filter spans its worktrees.
    void ctx.sync.worktrees.list(id).then(() => ctx.sync.worktrees.refresh(id))
  }, [selectedProject])
  useEffect(() => {
    // The project list is empty until the server store hydrates and the server answers; clearing the restored
    // selection against it would persist the loss.
    if (!servers.hydrated()) return
    const current = selection
    const directory = current.directory
    if (!directory) return
    const conn = servers.visible.find((conn) => ServerConnection.key(conn) === current.server)
    if (!conn) return
    const ctx = global.serverCtx(ServerConnection.key(conn))
    if (!ctx?.sync.project.ready()) return
    if (ctx.projects.used.some((project) => pathKey(project.worktree) === pathKey(directory))) return
    setSelection({
      server: current.server,
    })
  }, [servers.hydrated(), selection.server, selection.directory, projectKey])
  function setSelection(next: HomeProjectSelection) {
    layout.home.setSelection(next)
  }
  return {
    selection: {
      value: selection,
      set: setSelection,
      focusServer: (conn: ServerConnection.Any) =>
        setSelection({
          server: ServerConnection.key(conn),
        }),
    },
    server: {
      list: () => servers.visible,
      health: (conn: ServerConnection.Any) => global.servers.health[ServerConnection.key(conn)],
      label: servers.label,
      context: (conn: ServerConnection.Any) => global.serverCtx(ServerConnection.key(conn)),
      focused: focusedServer,
      focusedContext: focusedServerCtx,
      focusedSync,
    },
    project: {
      list: projects,
      selected: selectedProject,
      newSession: newSessionProject,
      forServer: (conn: ServerConnection.Any) => global.serverCtx(ServerConnection.key(conn))?.projects.used ?? [],
      select: (conn: ServerConnection.Any, directory: string) => {
        const key = ServerConnection.key(conn)
        if (isServerFailed(global.servers.health[key])) return
        if (
          !global
            .serverCtx(key)
            ?.projects.used
            .some((project) => project.worktree === directory)
        )
          return
        setSelection(toggleHomeProjectSelection(selection, key, directory))
      },
      add: async (conn: ServerConnection.Any, directories: string[]) => {
        const ctx = global.serverCtx(ServerConnection.key(conn))
        if (!ctx) return
        const project = await addProjects(ctx, directories)
        if (!project) return
        setSelection({
          server: ServerConnection.key(conn),
          directory: project.worktree,
        })
      },
      openNewSession: () => {
        const conn = focusedServer
        const project = newSessionProject
        if (!conn || !project) return
        sessions.openProjectNewSession(conn, project.worktree)
      },
      openProjectNewSession: sessions.openProjectNewSession,
      openProjectSession: sessions.openProjectSession,
    },
  }
}
export type HomeController = ReturnType<typeof createHomeController>
