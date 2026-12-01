/** @jsxImportSource react */
import { useMemo, useState } from "react"
import type { SessionDocument } from "../document"
import type { SessionUserActions } from "../actions"
import type { TimelineDetail } from "./detail"
import { createReactiveTimelineProjection, TimelineRow, type ReasoningMode } from "./projection"
import {
  SessionTimelineRow,
  SessionTimelineRowProvider,
  type SessionTimelineRowInput,
  type SessionUserPresentation,
} from "./session-timeline-row"

export type { SessionUserPresentation } from "./session-timeline-row"

export type SessionTimelineProps = {
  document: SessionDocument
  presentation?: Record<string, SessionUserPresentation | undefined>
  actions?: SessionUserActions
  reasoningMode?: ReasoningMode
  shellToolDefaultOpen?: boolean
  editToolDefaultOpen?: boolean
  timelineDetail?: TimelineDetail
  turnDiffs?: boolean
  /** The element id a user message renders with, so `#message-<id>` and navigation can land on it. */
  anchor?: (messageID: string) => string | undefined
  /** Reveals a tool part and returns whether it was found; rows use it to jump to a backgrounded shell call. */
  revealPart?: (target: string) => boolean
  centered?: boolean
  class?: string
}

/** The plain session timeline: one row per projected row, each rendering itself from the shared row context. */
export function SessionTimeline(props: SessionTimelineProps) {
  const input = useMemo<Omit<SessionTimelineRowInput, "disclosure">>(
    () => ({
      sessionID: props.document.sessionID,
      status: props.document.status,
      projection: createReactiveTimelineProjection({
        sessionMessages: props.document.messages,
        status: props.document.status,
        reasoningMode: props.reasoningMode ?? "compact",
        shellToolDefaultOpen: props.shellToolDefaultOpen ?? false,
        editToolDefaultOpen: props.editToolDefaultOpen ?? false,
        timelineDetail: props.timelineDetail,
        turnDiffs: props.turnDiffs ?? false,
      }),
      presentation: (message) => props.presentation?.[message.id],
      actions: props.actions,
      reasoningMode: props.reasoningMode ?? "compact",
      shellToolDefaultOpen: props.shellToolDefaultOpen ?? false,
      editToolDefaultOpen: props.editToolDefaultOpen ?? false,
      timelineDetail: props.timelineDetail,
      anchor: props.anchor,
      revealPart: props.revealPart,
      centered: props.centered,
      padding: "px-4 md:px-6",
    }),
    [
      props.document.sessionID,
      props.document.messages,
      props.document.status,
      props.presentation,
      props.actions,
      props.reasoningMode,
      props.shellToolDefaultOpen,
      props.editToolDefaultOpen,
      props.timelineDetail,
      props.turnDiffs,
      props.anchor,
      props.revealPart,
      props.centered,
    ],
  )
  // Every open tool body is a disclosure keyed by its part; the timeline owns them so a re-projected row keeps its
  // state, and so a cached timeline keeps the reader's choices.
  const [open, setOpen] = useState<Record<string, boolean | undefined>>({})
  const disclosure = useMemo(
    () => ({
      value: (key: string) => open[key],
      set: (key: string, next: boolean) => setOpen((current) => ({ ...current, [key]: next })),
    }),
    [open],
  )
  return (
    <div data-component="session-timeline" className={props.class}>
      <SessionTimelineRowProvider input={{ ...input, disclosure }}>
        {input.projection.rows.map((row) => (
          <SessionTimelineRow key={TimelineRow.key(row)} row={row} />
        ))}
      </SessionTimelineRowProvider>
    </div>
  )
}
