/** @jsxImportSource react */
import { useEffect, useRef, type ReactNode } from "react"
import { DataContext, useData } from "@aicraft/session-ui/context"
import { MarkdownContext, useMarkdown } from "@aicraft/session-ui/context/markdown"
import { createScopedCache } from "@/runtime/server/scoped-cache"
import { useWorkspaceLocation, WorkspaceLocationContext } from "@/workspaces/location"
import type { TimelineSessionSource } from "./controller"

const MAX_CACHED_SESSION_VIEWS = 16

/**
 * One rendered timeline per session, kept while the tab stays open.
 *
 * The Solid original rendered each view into a detached root so its DOM survived a route switch, and gave each view its
 * own copies of the providers that follow the selected Location. React unmounts a subtree to hide it, so this keeps the
 * rendered element per session instead: switching back returns the same element, and re-rendering it keeps the subtree
 * mounted with the inputs captured when the view was first created.
 */
export function useTimelineCache(
  session: TimelineSessionSource,
  render: (source: TimelineSessionSource, active: boolean) => ReactNode,
  visible: boolean,
  transcript: (sessionID: string) => readonly unknown[],
) {
  const data = useData()
  const markdown = useMarkdown()
  const location = useWorkspaceLocation()
  const views = useRef(new Map<string, ReactNode>())
  // The cache holds the elements it created; `get` is what both reads an existing one and records a new one.
  const cache = useRef(createScopedCache<ReactNode>(() => null, { maxEntries: MAX_CACHED_SESSION_VIEWS }))

  const key = session.identity.sessionKey
  const sessionID = session.identity.sessionID
  const active = visible && sessionID !== undefined

  // Session retention evicts the transcripts of closed sessions, and a view holding the old transcript goes with it;
  // reopening the session renders a new one.
  useEffect(() => {
    if (!sessionID) return
    if (transcript(sessionID).length !== 0) return
    if (active) return
    views.current.delete(key)
    cache.current.delete(key)
  }, [sessionID, key, active, transcript])

  useEffect(
    () => () => {
      views.current.clear()
      cache.current.clear()
    },
    [],
  )

  if (sessionID === undefined) return null

  // These providers follow the selected Location; each cached view reads the ones captured for its session, so a view
  // kept while another Location is selected never reads that Location's providers.
  const cached = views.current.get(key)
  if (cached !== undefined) return cached

  const element = (
    <WorkspaceLocationContext.Provider
      value={() => {
        const current = location()
        return { ...current, ref: { directory: current.ref.directory, workspaceID: current.ref.workspaceID } }
      }}
    >
      <DataContext.Provider
        value={{
          store: data.store,
          directory: data.directory,
          sessionID,
          agents: data.agents,
          backgroundCompaction: data.backgroundCompaction,
          navigateToSession: data.navigateToSession,
          sessionHref: data.sessionHref,
          readMedia: data.readMedia,
          peekMedia: data.peekMedia,
          shellRunning: data.shellRunning,
          shellOutput: active ? data.shellOutput : undefined,
          turnDiff: data.turnDiff,
        }}
      >
        <MarkdownContext.Provider
          value={
            markdown
              ? {
                  readImage: markdown.readImage,
                  openSession: markdown.openSession,
                  sessionTitle: markdown.sessionTitle,
                }
              : EMPTY_MARKDOWN
          }
        >
          {render(session, active)}
        </MarkdownContext.Provider>
      </DataContext.Provider>
    </WorkspaceLocationContext.Provider>
  )
  views.current.set(key, element)
  // Recording the key in the cache lets its entry budget evict the oldest view's slot.
  cache.current.get(key)
  return element
}

const EMPTY_MARKDOWN = {
  readImage: undefined,
  openSession: undefined,
  sessionTitle: undefined,
}
