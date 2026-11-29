/** @jsxImportSource react */
import type { SessionInfo, SessionMessageInfo, SessionMessageUser } from "@aicraft/client/promise"
import { useMemo } from "react"
import { createStore } from "@aicraft/ui/react"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useData } from "@/runtime/server/current"
import { containsDirectory } from "@aicraft/util/path"
import { isProjectDirectory, isWorkspaceDirectory } from "@/workspaces/paths"
import { projectForSession } from "@/shell/layout/helpers"
import { selectSessionUserMessages, selectVisibleSessionUserMessages } from "./session-domain"
import { useSessionLayout } from "./session-layout"
import { createSessionOwnership } from "./session-ownership"
import { useTabs } from "@/shell/tabs/tabs"
import { useServer } from "@/runtime/server/current"
import type { ServerCtx } from "@/runtime/server/runtime"
const emptyMessages: SessionMessageInfo[] = []
const emptyUserMessages: SessionMessageUser[] = []
const idle = {
  type: "idle" as const,
}

// A screen clear hides messages up to a session-local boundary without touching the server transcript, so a session
// model can be recreated on navigation without losing it. A reload starts from the full transcript again.
const [clearedAt, setClearedAt] = createStore<Record<string, number | undefined>>({})
export function useSessionModel() {
  const data = useData()
  const server = useServer()
  const shellTabs = useTabs()
  const layout = useSessionLayout()
  const location = useWorkspaceLocation()
  const isDesktop = createMediaQuery("(min-width: 768px)")
  const sessionID = useMemo(() => layout.params.id, [])
  const info = useMemo(() => {
    const id = sessionID
    return id ? data.session.get(id) : undefined
  }, [sessionID])
  const parentID = useMemo(() => {
    const current = info?.parentID
    if (current) return current
    const id = sessionID
    if (!id) return
    const tab = shellTabs.store.find(
      (item) => item.type === "session" && item.server === server.key && item.routeSessionId === id,
    )
    return tab?.type === "session" ? (tab.routeParentId ?? tab.sessionId) : undefined
  }, [info, sessionID])
  const parent = useMemo(() => {
    const id = parentID
    return id ? data.session.get(id) : undefined
  }, [parentID])
  const status = useMemo(() => {
    const id = sessionID
    return id && data.session.status(id) === "running"
      ? {
          type: "busy" as const,
        }
      : idle
  }, [sessionID])
  const messages = useMemo(() => {
    const id = sessionID
    return id ? data.session.message.list(id) : emptyMessages
  }, [sessionID])
  const userMessages = useMemo(() => selectSessionUserMessages(messages), [messages])
  const revertMessageID = useMemo(() => info?.revert?.messageID, [info])
  const visibleUserMessages = useMemo(
    () => selectVisibleSessionUserMessages(userMessages, revertMessageID),
    [userMessages, revertMessageID],
  )
  const project = useMemo(() => sessionProject(data, info, location().directory), [info])
  const screenClearedAt = useMemo(() => {
    const key = layout.sessionKey()
    return key ? clearedAt[key] : undefined
  }, [])
  const clearScreen = () => {
    const key = layout.sessionKey()
    const id = sessionID
    if (!key || !id) return
    const times = [
      data.session.message.list(id).at(-1)?.time.created,
      data.session.pending.list(id).at(-1)?.time.created,
    ].filter((value): value is number => value !== undefined)
    if (times.length === 0) return
    setClearedAt(key, Math.max(...times) + 1)
  }
  return {
    shared: {
      data,
    },
    project,
    isDesktop,
    workspace: {
      directory: useMemo(() => info?.location.directory ?? location().directory, [info]),
      current: useMemo(() => sessionInWorkspace(server.ctx.sync.data.project, info, location().directory), [info]),
    },
    identity: {
      params: layout.params,
      sessionID,
      sessionKey: layout.sessionKey,
      workspaceKey: layout.workspaceKey,
    },
    data: {
      info,
      parent,
      parentID,
      isChild: useMemo(() => info?.subagent === true, [info]),
      status,
      working: useMemo(() => {
        const id = sessionID
        return id ? data.session.status(id) === "running" : false
      }, [sessionID]),
      revertMessageID,
    },
    history: {
      messages,
      userMessages,
      visibleUserMessages,
      lastUserMessage: useMemo(() => visibleUserMessages.at(-1), [visibleUserMessages]),
    },
    layout: {
      tabs: layout.tabs,
      view: layout.view,
      tabKey: layout.tabKey,
      sessionKey: layout.sessionKey,
    },
    view: {
      clearedAt: screenClearedAt,
      clear: clearScreen,
    },
    ownership: createSessionOwnership(layout.sessionKey),
  }
}
export type SessionModel = ReturnType<typeof useSessionModel>

/**
 * A session's project from raw server metadata: its project id's, else the project whose root contains `directory`.
 * Global sync's enriched project replaces it once listed.
 */
export function sessionProject(data: ServerCtx["data"], info: SessionInfo | undefined, directory: string) {
  const value = info?.projectID
    ? data.project.get(info.projectID)
    : data.project.list().find((item) => containsDirectory(item.canonical, directory))
  if (!value) return
  return {
    ...value,
    worktree: value.canonical,
    worktrees: [],
  }
}

/** The session runs in a worktree or sandbox of its project rather than the project root. */
export function sessionInWorkspace(
  projects: ServerCtx["sync"]["data"]["project"],
  info: SessionInfo | undefined,
  fallback: string,
) {
  const directory = info?.location.directory ?? fallback
  // Global sync enriches projects with discovered worktrees; raw project metadata does not.
  const value = info ? projectForSession(info, projects) : projects.find((item) => isProjectDirectory(item, directory))
  return isWorkspaceDirectory(value, directory)
}
