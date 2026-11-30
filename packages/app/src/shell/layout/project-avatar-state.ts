/** @jsxImportSource react */
import { Accessor } from "@aicraft/ui/react"
import type { SessionInfo } from "@aicraft/client/promise"
import { useGlobal, useServerCtx, type ServerCtx } from "@/runtime/server/runtime"
import { sessionPermissionRequest, sessionFormRequest } from "@/session/requests/session-request-tree"
import { needsUser } from "@/session/requests/auto-approve-machine"
import { ServerConnection } from "@/runtime/server/registry"
import { projectSettingsKey, useSettings } from "@/settings/model"
type ServerData = ServerCtx["data"]

// Without a server (no session in view) the session reads as idle and read.
export function useSessionTabAvatarState(
  server: Accessor<ServerConnection.Key | undefined>,
  sessionId: Accessor<string>,
  root?: Accessor<boolean>,
  snapshot?: Accessor<SessionInfo | undefined>,
) {
  const global = useGlobal()
  const settings = useSettings()
  const connection = () =>
    global.servers.list().find((item) => ServerConnection.key(item) === server())
  const ctx = useServerCtx(connection)()
  // Every value below reads the server's live session store, so it is derived on each render rather than memoized:
  // a memo keyed on the props would freeze the row's unread and busy state at its first paint.
  const attention = ctx
    ? (() => {
        const project = projectSettingsKey(ctx.sdk.scope, ctx.data.session.get(sessionId())?.projectID)
        const requests = sessionRequests(ctx, sessionId(), !!root?.(), settings.permissions.autoApproves(project))
        return !!requests.permission || !!requests.form
      })()
    : false
  const unread = attention || (ctx?.notification.session.unread(sessionId(), snapshot?.()) ?? false)
  const loading = !ctx || attention ? false : sessionLoading(ctx.data, sessionId(), !!root?.())
  return {
    unread,
    loading,
    attention,
  }
}

// The pending permission and form request that waits on the user anywhere in the session (or its family, for roots).
// A permission counts by the same rule as the dock, so one auto-approve gave up on still marks the session.
export function sessionRequests(ctx: ServerCtx, sessionId: string, root: boolean, autoApprove: boolean) {
  const data = ctx.data
  const sessions = root
    ? [...new Set([sessionId, ...data.session.family(sessionId)])].flatMap((id) => {
        const info = data.session.get(id)
        return info ? [info] : []
      })
    : data.session.list()
  return {
    permission: sessionPermissionRequest(sessions, data.session.permission.list, sessionId, (item) =>
      needsUser(ctx.autoApprove.state(item.id), autoApprove),
    ),
    form: sessionFormRequest(sessions, data.session.form.list, sessionId),
  }
}
export type SessionRequests = ReturnType<typeof sessionRequests>

/** A root session reads busy while any session in its family is, so one row's ring covers the whole tree. */
function sessionLoading(data: ServerData, sessionId: string, root: boolean) {
  if (root)
    return data.session
      .list()
      .some((session) => data.session.root(session.id) === sessionId && sessionBusy(data, session.id))
  return sessionBusy(data, sessionId)
}

// Like the TUI, work waiting in the inbox counts as busy; parked synthetic context does not.
export function sessionBusy(data: ServerData, sessionId: string) {
  return (
    data.session.status(sessionId) === "running" ||
    data.session.pending.list(sessionId).some((item) => item.type !== "synthetic")
  )
}
