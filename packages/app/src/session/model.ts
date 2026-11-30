/** @jsxImportSource react */
import { useMemo } from "react"
import { useMediaQuery } from "@aicraft/ui/use-media-query";
import { createStore } from "@aicraft/ui/state"
import { useStore } from "@aicraft/ui/state/react"
import type { SessionInfo, SessionMessageInfo } from "@aicraft/client/promise"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useData } from "@/runtime/server/current"
import { containsDirectory } from "@aicraft/util/path"
import { isProjectDirectory, isWorkspaceDirectory } from "@/workspaces/paths"
import { projectForSession } from "@/shell/layout/helpers"
import { selectSessionUserMessages, selectVisibleSessionUserMessages } from "./session-domain"
import { useSessionLayout } from "./session-layout"
import { useSessionOwnership } from "./session-ownership"
import { useTabs } from "@/shell/tabs/tabs"
import { useServer } from "@/runtime/server/current"
import type { ServerCtx } from "@/runtime/server/runtime"

const emptyMessages: SessionMessageInfo[] = []
const idle = {
  type: "idle" as const,
}

// A screen clear hides messages up to a session-local boundary without touching the server transcript, so a session
// model can be recreated on navigation without losing it. A reload starts from the full transcript again. This is
// app-wide state read by non-rendering code, so it lives in a module store, not in the component.
const cleared = createStore<Record<string, number | undefined>>({})

export function useSessionModel() {
  const data = useData()
  const server = useServer()
  const shellTabs = useTabs()
  const layout = useSessionLayout()
  const location = useWorkspaceLocation()
  const isDesktop = useMediaQuery("(min-width: 768px)")
  const sessionID = layout.params.id
  const info = sessionID ? data.session.get(sessionID) : undefined
  const parentID = useMemo(() => {
    if (info?.parentID) return info.parentID
    if (!sessionID) return
    const tab = shellTabs.store.find(
      (item) => item.type === "session" && item.server === server.key && item.routeSessionId === sessionID,
    )
    return tab?.type === "session" ? (tab.routeParentId ?? tab.sessionId) : undefined
  }, [info, sessionID, shellTabs, server.key])
  const parent = parentID ? data.session.get(parentID) : undefined
  const status = sessionID && data.session.status(sessionID) === "running" ? { type: "busy" as const } : idle
  const messages = sessionID ? data.session.message.list(sessionID) : emptyMessages
  const userMessages = selectSessionUserMessages(messages)
  const revertMessageID = info?.revert?.messageID
  const visibleUserMessages = selectVisibleSessionUserMessages(userMessages, revertMessageID)
  const project = sessionProject(data, info, location().directory)
  // 「清屏」边界存在模块 store 里，别的组件写入后必须让这里重渲染；直接 getState() 读不到后续更新。
  const screenClearedAt = useStore(cleared, (state) => state[layout.sessionKey])
  const clearScreen = () => {
    const key = layout.sessionKey
    if (!key || !sessionID) return
    const times = [
      data.session.message.list(sessionID).at(-1)?.time.created,
      data.session.pending.list(sessionID).at(-1)?.time.created,
    ].filter((value): value is number => value !== undefined)
    if (times.length === 0) return
    cleared.setState({ [key]: Math.max(...times) + 1 })
  }
  return {
    shared: {
      data,
    },
    project,
    isDesktop,
    workspace: {
      directory: info?.location.directory ?? location().directory,
      current: sessionInWorkspace(server.ctx.sync.data.project, info, location().directory),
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
      isChild: info?.subagent === true,
      status,
      working: sessionID ? data.session.status(sessionID) === "running" : false,
      revertMessageID,
    },
    history: {
      messages,
      userMessages,
      visibleUserMessages,
      lastUserMessage: visibleUserMessages.at(-1),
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
    ownership: useSessionOwnership(layout.sessionKey),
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
