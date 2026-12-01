/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { useData } from "@/runtime/server/current"
import { getSessionMessageHandoff } from "@/session/handoff"
import type { SessionModel } from "../model"

/**
 * Loads the tail of a session's transcript and inbox, and reports whether the view can already show something.
 *
 * The load is a plain effect rather than a React resource: the screen decides when to mount the timeline, so a
 * suspending read here would blank the whole session route instead of showing the loading row it already has.
 */
export function useTimelineModel(input: {
  session: Pick<SessionModel, "identity" | "history" | "ownership">
}) {
  const data = useData()
  const sessionID = input.session.identity.sessionID
  const profile = input.session.identity.sessionKey
  const [failure, setFailure] = useState<unknown>(undefined)
  // The session whose first transcript load has settled. A session with no delivered messages is still ready once
  // its load answers; without this it stayed on the loading row forever.
  const [loadedFor, setLoadedFor] = useState<string | undefined>(undefined)
  const abandoned = useRef(false)

  useEffect(() => {
    abandoned.current = false
    setFailure(undefined)

    if (!sessionID) return
    void Promise.all([data.session.message.sync(sessionID), data.session.pending.sync(sessionID)]).then(
      () => {
        if (!abandoned.current) setLoadedFor(sessionID)
      },
      (cause: unknown) => {
        if (!abandoned.current) setFailure(cause)
      },
    )

    return () => {
      abandoned.current = true
    }
  }, [data, sessionID])

  // Show the already loaded tail before the load settles. Opening loads one page; older history arrives when the
  // reader scrolls up, not eagerly. Undelivered inbox rows load with the inbox, not the transcript, so alone they are
  // no tail; a first prompt shows through its handoff.
  const ready =
    !sessionID ||
    loadedFor === sessionID ||
    data.session.message.list(sessionID).some((message) => !data.session.input.has(sessionID, message.id)) ||
    !!getSessionMessageHandoff(profile)

  const more = () => (sessionID ? data.session.message.more(sessionID) : false)

  return {
    history: {
      loadMore: (id: string, signal: AbortSignal) =>
        data.session.message.loadMore(id, {
          signal,
        }),
      more,
    },
    lastUserMessage: input.session.history.lastUserMessage,
    messages: input.session.history.messages,
    ready,
    resource: {
      error: failure,
    },
    visibleUserMessages: input.session.history.visibleUserMessages,
  }
}

export type TimelineModel = ReturnType<typeof useTimelineModel>
