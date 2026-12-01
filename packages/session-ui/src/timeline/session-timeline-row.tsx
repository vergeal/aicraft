/** @jsxImportSource react */
import { clsx } from "clsx"
import { createElement } from "react"
import type {
  SessionMessageAssistant,
  SessionMessageInfo,
  SessionMessageUser,
  SessionStatus,
} from "@aicraft/client/promise"
import { useI18n } from "@aicraft/ui/context/i18n"
import { SessionTurn } from "@aicraft/util/session-turn"
import { Predicate } from "effect"
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { DiffChanges } from "@aicraft/ui/diff-changes"
import { Icon } from "@aicraft/ui/icon"
import { TextShimmer } from "@aicraft/ui/text-shimmer"
import { enter, Spring, frameLoop, prefersReducedMotion } from "@aicraft/ui/motion"
import { springStyle } from "@aicraft/ui/motion/solid"
import type { SessionUserActions, SessionUserAttachmentReference, SessionUserComment } from "../actions"
import { useData } from "../context"
import { useSources } from "../context/sources"
import { turnSources } from "../sources/sources"
import { TimelineSeparator } from "../components/timeline-separator"
import {
  SessionAssistantContent,
  SessionContextToolGroup,
  SessionShellMessage,
  SessionUserMessage,
  currentContentDefaultOpen,
} from "../message/current-message"
import {
  currentToolError,
  currentToolInput,
  currentToolMetadata,
  currentToolOutput,
} from "../message/current-tool-state"
import {
  AssistantReasoningContent,
  SessionCompactionMessage,
  SessionCompactionQueued,
} from "../message/message-content"
import { ConsoleOutput, taskAgentName, ToolDisplay, ToolRegistry, type ContextGroupPart } from "../tools/tool-renderer"
import { BasicTool, GenericTool } from "../components/basic-tool"
import { SessionRetry } from "../components/session-retry"
import { timelineCategory, type TimelineDetail } from "./detail"
import { userMessageRuns, userRunSpring } from "./user-runs"
import { attached } from "../components/message-file"
import {
  createReactiveTimelineProjection,
  Timeline,
  TimelineRow,
  unwrapErrorMessage,
  type PartGroup,
  type PartRef,
  type ReasoningMode,
} from "./projection"
import { IDLE_TURN_PHASE, sameRef, viewTurnPhase } from "./turn-phase-machine"
import "./timeline-row.css"

const emptyAssistantMessages: SessionMessageAssistant[] = []

// Past this many files, the rest of a turn's changes wait behind "Show all".
const turnDiffFileLimit = 5

type Projection = ReturnType<typeof createReactiveTimelineProjection>
type FramedTimelineRow = Exclude<TimelineRow.TimelineRow, TimelineRow.TurnGap>
type Outcome = "completed" | "error" | "cancelled"

export type SessionUserPresentation = {
  displayText?: string
  comments?: SessionUserComment[]
  references?: SessionUserAttachmentReference[]
  /** A voice call's agent sent it on the user's behalf. */
  voice?: boolean
}

/** Everything a row reads from the timeline above it: the projection, the disclosure store and the host's actions. */
export type SessionTimelineRowInput = {
  sessionID: string
  status: SessionStatus
  projection: Projection
  presentation: (message: SessionMessageUser) => SessionUserPresentation | undefined
  actions?: SessionUserActions
  reasoningMode: ReasoningMode
  shellToolDefaultOpen: boolean
  editToolDefaultOpen: boolean
  timelineDetail?: TimelineDetail
  foldUserMessages?: boolean
  disclosure: {
    value: (key: string) => boolean | undefined
    set: (key: string, open: boolean) => void
    patchGroupKeys?: Map<string, string>
  }
  centered?: boolean
  padding?: string
  anchor?: (messageID: string) => string | undefined
  /** Scrolls to and expands the tool call named by its ID or by the shell ID a backgrounded shell call reports. */
  revealPart?: (target: string) => boolean
}

type RowContextValue = SessionTimelineRowInput & {
  i18n: ReturnType<typeof useI18n>
  data: ReturnType<typeof useData>
  sourcesHost: ReturnType<typeof useSources>
  patchOwners: Map<string, string>
  patches: {
    read: (part: SessionMessageAssistant["content"][number]) => string | undefined
    write: (part: SessionMessageAssistant["content"][number], partID: string) => void
  }
  turns: {
    messages: SessionMessageInfo[]
    legacy: ReturnType<typeof SessionTurn.legacy>
    indexes: Map<string, number>
  }
  runs: ReturnType<typeof userMessageRuns>
  phase: (messageID: string) => ReturnType<typeof viewTurnPhase>
  duration: (messageID: string) => number | null | undefined
  copyContentID: (messageID: string) => string | undefined | null
  contentDefaultOpen: (item: SessionMessageAssistant["content"][number]) => boolean | undefined
  hideShellTool: (item: SessionMessageAssistant["content"][number]) => boolean
  space: string
}

const RowContext = createContext<RowContextValue | undefined>(undefined)

function useRow(): RowContextValue {
  const value = useContext(RowContext)
  if (!value) throw new Error("A timeline row must render inside SessionTimelineRowProvider")
  return value
}

/** Provides the values every row of one timeline reads. Rows are components, so the context is the whole hand-off. */
export function SessionTimelineRowProvider(props: { input: SessionTimelineRowInput; children: ReactNode }) {
  const i18n = useI18n()
  const data = useData()
  const sourcesHost = useSources()
  const input = props.input
  const patchGroupKeys = input.disclosure.patchGroupKeys ?? new Map<string, string>()
  // A tool's part identity is stable for the timeline's lifetime, so the cache lives here and not per row.
  const patches = useMemo(() => {
    const map = new WeakMap<SessionMessageAssistant["content"][number], string>()
    return {
      read: (part: SessionMessageAssistant["content"][number]) => map.get(part),
      write: (part: SessionMessageAssistant["content"][number], partID: string) => {
        map.set(part, partID)
      },
    }
  }, [])
  const turns = useMemo(() => {
    const messages = [...input.projection.messageByID.values()]
    return {
      messages,
      legacy: SessionTurn.legacy(messages),
      indexes: new Map(messages.map((message, index) => [message.id, index])),
    }
  }, [input.projection])
  const patchOwners = useMemo(() => {
    const owners = new Map<string, string>()
    // Track status changes before a group is first opened: a failed file change can split an existing group without
    // changing the projection's row identities.
    for (const row of input.projection.rows) {
      if (!Predicate.isTagged(row, "AssistantPart") || row.group.type !== "context") continue
      for (const ref of row.group.refs) {
        const content = Timeline.resolveContent(input.projection.messageByID.get(ref.messageID), ref.partID)
        if (
          content?.type !== "tool" ||
          !["edit", "write", "patch"].includes(content.name) ||
          content.state.status === "error"
        )
          continue
        const part = `${ref.messageID}:${ref.partID}`
        const key = patchGroupKeys.get(part)
        if (key && !owners.has(key)) owners.set(key, part)
      }
    }
    return owners
  }, [input.projection, patchGroupKeys])
  const runs = useMemo(() => {
    const messages = input.projection.messageByID
    const context = input.projection.userContextByID
    return userMessageRuns(input.projection.rows, [...messages.values()], (id) => {
      const message = messages.get(id)
      const user = context.get(id)
      if (message?.type !== "user" || !user) return undefined
      const status = input.actions?.pending?.status(id)
      const presentation = input.presentation(message)
      return {
        kind: status === "steering" || status === "stranded" ? "pending" : "sent",
        agent: user.agent,
        model: user.model,
        text: !!(presentation?.displayText ?? message.text),
        attachments: (message.files ?? []).some(attached) || !!presentation?.references?.length,
      }
    })
  }, [input.projection, input.actions, input.presentation])
  const phase = (messageID: string) =>
    viewTurnPhase(input.projection.turnPhaseByID.get(messageID) ?? IDLE_TURN_PHASE)
  const duration = (messageID: string) => {
    const user = input.projection.messageByID.get(messageID)
    if (user?.type !== "user") return null
    const message = input.projection.assistantMessagesByParent
      .get(messageID)
      ?.findLast((message) => message.time.completed !== undefined)
    if (message?.time.completed === undefined || message.time.completed < user.time.created) return undefined
    return SessionTurn.duration(turns.messages, message, {
      index: turns.indexes.get(message.id),
      legacy: turns.legacy,
    })
  }
  const copyContentID = (messageID: string) => {
    if (phase(messageID).hideCopy) return null
    const message = input.projection.assistantMessagesByParent
      .get(messageID)
      ?.findLast((message) => message.content.some((content) => content.type === "text" && !!content.text.trim()))
    return message
      ? Timeline.contentEntries(message).findLast(
          (entry) => entry.content.type === "text" && !!entry.content.text.trim(),
        )?.id
      : undefined
  }
  const contentDefaultOpen = (item: SessionMessageAssistant["content"][number]) => {
    if (item.type === "tool" && item.name === "execute") return true
    if (input.timelineDetail) {
      const category = timelineCategory(item)
      if (category === "shell" || category === "edit" || category === "thinking")
        return input.timelineDetail[category].details === "expanded"
    }
    if (item.type === "reasoning") return input.reasoningMode === "full"
    return currentContentDefaultOpen(item, input.shellToolDefaultOpen, input.editToolDefaultOpen)
  }
  // A hidden shell placement removes the command and its output from the transcript, failures included.
  const hideShellTool = (item: SessionMessageAssistant["content"][number]) =>
    item.type === "tool" && timelineCategory(item) === "shell" && input.timelineDetail?.shell.placement === "hidden"
  const value = useMemo<RowContextValue>(
    () => ({
      ...input,
      i18n,
      data,
      sourcesHost,
      patchOwners,
      patches,
      turns,
      runs,
      phase,
      duration,
      copyContentID,
      contentDefaultOpen,
      hideShellTool,
      space: input.padding ?? "px-4 md:px-6",
    }),
    [input, i18n, data, sourcesHost, patchOwners, patches, turns, runs],
  )
  return <RowContext.Provider value={value}>{props.children}</RowContext.Provider>
}

/** One row of the timeline, keyed by the projection's row key. */
export function SessionTimelineRow(props: { row: TimelineRow.TimelineRow; onSizeChange?: () => void }) {
  const row = props.row
  if (Predicate.isTagged(row, "TurnGap")) return <TurnGap messageID={row.userMessageID} />
  // The host owns live status and renders this slot itself.
  if (Predicate.isTagged(row, "Activity")) return null
  if (Predicate.isTagged(row, "UserMessage")) return <UserRow row={row} />
  if (Predicate.isTagged(row, "Shell")) return <Frame row={row}><Shell messageID={row.messageID} /></Frame>
  if (Predicate.isTagged(row, "Notice"))
    return (
      <Frame row={row}>
        <Notice messageID={row.messageID} wake={row.userMessageID === row.messageID} />
      </Frame>
    )
  if (Predicate.isTagged(row, "TurnDivider")) return <TurnDivider row={row} />
  if (Predicate.isTagged(row, "CompactionQueued")) return <QueuedCompactionRow row={row} />
  if (Predicate.isTagged(row, "AssistantPart")) return <AssistantRow row={row} onSizeChange={props.onSizeChange} />
  if (Predicate.isTagged(row, "Thinking")) return <ThinkingRow row={row} onSizeChange={props.onSizeChange} />
  if (Predicate.isTagged(row, "TurnDiff"))
    return (
      <Frame row={row}>
        <div data-slot="session-turn-message-container" className={`w-full ${useRow().space}`}>
          <TurnDiff row={row} onSizeChange={props.onSizeChange} />
        </div>
      </Frame>
    )
  if (Predicate.isTagged(row, "Retry")) return <RetryRow row={row} />
  return <LimitRow row={row} />
}

function UserRow(props: { row: TimelineRow.UserMessage }) {
  const ctx = useRow()
  const message = ctx.projection.messageByID.get(props.row.userMessageID)
  const user = message?.type === "user" ? message : undefined
  const context = ctx.projection.userContextByID.get(props.row.userMessageID)
  const previous = ctx.projection.previousSelectionByID.get(props.row.userMessageID)
  if (!user) return null
  const presentation = ctx.presentation(user)
  return (
    <Frame row={props.row}>
      <div data-slot="session-turn-message-container" className={`w-full ${ctx.space}`}>
        <div data-slot="session-turn-message-content" aria-live="off">
          <SessionUserMessage
            sessionID={ctx.sessionID}
            message={user}
            displayText={presentation?.displayText}
            comments={presentation?.comments}
            references={presentation?.references}
            voice={presentation?.voice}
            historicalAgent={context?.agent ?? ""}
            historicalModel={
              context?.model ?? {
                id: "",
                providerID: "",
              }
            }
            previousSelection={previous}
            actions={ctx.actions}
            run={ctx.runs.get(props.row.userMessageID)}
            fold={ctx.foldUserMessages}
            expanded={ctx.disclosure.value(`user-expanded:${user.id}`)}
            onExpandedChange={(open) => ctx.disclosure.set(`user-expanded:${user.id}`, open)}
          />
        </div>
      </div>
    </Frame>
  )
}

function TurnDivider(props: { row: TimelineRow.TurnDivider }) {
  const ctx = useRow()
  return (
    <Frame row={props.row}>
      <div data-slot="session-turn-message-container" className={`w-full ${ctx.space}`}>
        <div data-slot="session-turn-compaction">
          <div className="py-2">
            <TimelineSeparator label={ctx.i18n.t("ui.message.interrupted")} />
          </div>
        </div>
      </div>
    </Frame>
  )
}

function QueuedCompactionRow(props: { row: TimelineRow.CompactionQueued }) {
  const ctx = useRow()
  return (
    <Frame row={props.row}>
      <div data-slot="session-turn-message-container" className={`w-full ${ctx.space}`}>
        <div data-slot="session-turn-compaction">
          <SessionCompactionQueued />
        </div>
      </div>
    </Frame>
  )
}

function RetryRow(props: { row: TimelineRow.Retry }) {
  const ctx = useRow()
  return (
    <Frame row={props.row}>
      <div data-slot="session-turn-message-container" className={`w-full ${ctx.space}`}>
        <SessionRetry
          status={{
            type: "retry",
            attempt: props.row.attempt,
            message: props.row.message,
            next: props.row.next,
          }}
          show={ctx.projection.activeMessageID === props.row.userMessageID}
        />
      </div>
    </Frame>
  )
}

function ThinkingRow(props: { row: TimelineRow.Thinking; onSizeChange?: () => void }) {
  const ctx = useRow()
  const ref = props.row.ref
  const content = Timeline.resolveContent(ctx.projection.messageByID.get(ref.messageID), ref.partID)
  return (
    <Frame row={props.row}>
      <div data-slot="session-turn-message-container" className={`w-full ${ctx.space}`}>
        <div data-slot="session-turn-thinking-row">
          {content?.type === "reasoning" && (
            <AssistantReasoningContent
              id={ref.partID}
              content={content}
              streaming
              defaultOpen={
                ctx.timelineDetail
                  ? ctx.timelineDetail.thinking.details === "expanded"
                  : ctx.reasoningMode === "full"
              }
              open={
                ctx.disclosure.value(ref.partID) ??
                (ctx.timelineDetail ? ctx.timelineDetail.thinking.details === "expanded" : undefined)
              }
              onOpenChange={(open) => ctx.disclosure.set(ref.partID, open)}
              onContentRendered={props.onSizeChange}
            />
          )}
        </div>
      </div>
    </Frame>
  )
}

function AssistantRow(props: { row: TimelineRow.AssistantPart; onSizeChange?: () => void }) {
  const ctx = useRow()
  const group = props.row.group
  if (group.type === "context") return <ContextGroup row={props.row} group={group} onSizeChange={props.onSizeChange} />
  if (group.type === "commands") return <CommandsGroup group={group} onSizeChange={props.onSizeChange} />
  const ref = group.type === "part" ? group.ref : undefined
  const message = ref ? ctx.projection.messageByID.get(ref.messageID) : undefined
  if (!ref || message?.type !== "assistant") return null
  const content = Timeline.resolveContent(message, ref.partID)
  const shown = content && !ctx.hideShellTool(content) ? content : undefined
  if (!shown) return null
  const defaultOpen = ctx.contentDefaultOpen(shown)
  const sources =
    ctx.sourcesHost?.enabled && ctx.copyContentID(props.row.userMessageID) === ref.partID
      ? turnSources(ctx.projection.assistantMessagesByParent.get(props.row.userMessageID) ?? emptyAssistantMessages)
      : undefined
  const turnTokensPerSecond = (() => {
    if (ctx.copyContentID(props.row.userMessageID) !== ref.partID) return undefined
    const messages = ctx.projection.assistantMessagesByParent.get(props.row.userMessageID) ?? emptyAssistantMessages
    const last = messages.at(-1)
    if (!last) return undefined
    return SessionTurn.tokensPerSecond(ctx.turns.messages, last, {
      index: ctx.turns.indexes.get(last.id),
      legacy: ctx.turns.legacy,
    })
  })()
  const disclosureKey = shown.type === "reasoning" ? ref.partID : props.row.group.key
  return (
    <Frame row={props.row}>
      <div data-slot="session-turn-message-container" className={`w-full ${ctx.space}`}>
        <div
          data-slot="session-turn-assistant-content"
          aria-hidden={ctx.phase(props.row.userMessageID).live}
        >
          <SessionAssistantContent
            message={message}
            content={shown}
            contentID={ref.partID}
            showAssistantCopyPartID={ctx.copyContentID(props.row.userMessageID)}
            onFork={
              ctx.actions?.forkAfter
                ? () =>
                    ctx.actions?.forkAfter?.({
                      sessionID: ctx.sessionID,
                      messageID: message.id,
                    })
                : undefined
            }
            turnDurationMs={ctx.duration(props.row.userMessageID)}
            turnTokensPerSecond={turnTokensPerSecond}
            sources={sources && sources.steps.length > 0 ? sources : undefined}
            onOpenSources={() => ctx.sourcesHost?.open(props.row.userMessageID)}
            defaultOpen={defaultOpen}
            toolOpen={ctx.disclosure.value(disclosureKey) ?? defaultOpen}
            onToolOpenChange={(open) => ctx.disclosure.set(disclosureKey, open)}
            onContentRendered={props.onSizeChange}
          />
        </div>
      </div>
    </Frame>
  )
}

function ContextGroup(props: {
  row: TimelineRow.AssistantPart
  group: Extract<PartGroup, { type: "context" }>
  onSizeChange?: () => void
}) {
  const ctx = useRow()
  const group = props.group
  const contents = useMemo(() => indexGroupContents(ctx, group.refs), [ctx, group])
  const parts = useMemo(() => {
    const streaming = ctx.phase(props.row.userMessageID).streamingReasoningRef
    return group.refs.flatMap<ContextGroupPart>((ref) => {
      const content = contents.get(ref.messageID)?.get(ref.partID)
      if (content?.type === "tool") {
        if (ctx.hideShellTool(content)) return []
        ctx.patches.write(content, `${ref.messageID}:${ref.partID}`)
        return [content]
      }
      if (content?.type === "reasoning")
        return [
          {
            ...content,
            id: ref.partID,
            streaming: sameRef(streaming, ref),
          },
        ]
      const message = ctx.projection.messageByID.get(ref.messageID)
      if (content?.type === "text" && message?.type === "assistant")
        return [
          {
            type: "text",
            id: ref.partID,
            render: () => <SessionAssistantContent message={message} content={content} contentID={ref.partID} />,
          },
        ]
      if (ref.messageID !== ref.partID || !message) return []
      if (message.type === "shell")
        return [
          {
            type: "shell",
            id: ref.partID,
            render: () => <Shell messageID={ref.messageID} grouped onSizeChange={props.onSizeChange} />,
          },
        ]
      if (message.type !== "assistant" && message.type !== "user")
        return [
          {
            type: "notice",
            id: ref.partID,
            render: () => <Notice messageID={ref.messageID} grouped />,
          },
        ]
      return []
    })
  }, [ctx, group, props.row.userMessageID, props.onSizeChange, contents])
  const key = `context:${group.key}`
  return (
    <Frame row={props.row}>
      <div className="contents" data-notices-only={parts.every((part) => part.type === "notice") ? "" : undefined}>
        <SessionContextToolGroup
          parts={parts}
          patchGroupKey={(tools) => {
            const parts = tools.map((tool) => ctx.patches.read(tool)!)
            // After a split, only the subgroup with the earliest surviving member keeps the old anchor.
            const key =
              parts
                .map((part) => ctx.disclosure.patchGroupKeys?.get(part))
                .find((key) => key !== undefined && parts.includes(ctx.patchOwners.get(key)!)) ?? parts[0]!
            parts.forEach((part) => ctx.disclosure.patchGroupKeys?.set(part, key))
            return key
          }}
          reasoningDefaultOpen={
            ctx.timelineDetail
              ? ctx.timelineDetail.thinking.details === "expanded"
              : ctx.reasoningMode === "full"
          }
          reasoningOpen={(id) => ctx.disclosure.value(id)}
          onReasoningOpenChange={(id, open) => ctx.disclosure.set(id, open)}
          toolDefaultOpen={(tool) =>
            ctx.timelineDetail || tool.name === "execute" ? ctx.contentDefaultOpen(tool) : false
          }
          toolOpen={(id) => ctx.disclosure.value(`${group.key}:tool:${id}`)}
          onToolOpenChange={(id, open) => ctx.disclosure.set(`${group.key}:tool:${id}`, open)}
          fileOpen={(path) =>
            ctx.disclosure.value(`patch:${path}`) ?? ctx.timelineDetail?.edit.details === "expanded"
          }
          onFileOpenChange={(path, open) => ctx.disclosure.set(`patch:${path}`, open)}
          open={ctx.disclosure.value(key) === true}
          busy={
            ctx.phase(props.row.userMessageID).live &&
            ctx.projection.lastAssistantGroupKey.get(props.row.userMessageID) === group.key
          }
          onOpenChange={(open) => ctx.disclosure.set(key, open)}
          onSizeChange={props.onSizeChange}
        />
      </div>
    </Frame>
  )
}

function CommandsGroup(props: {
  group: Extract<PartGroup, { type: "commands" }>
  onSizeChange?: () => void
}) {
  const ctx = useRow()
  const group = props.group
  const contents = useMemo(() => indexGroupContents(ctx, group.refs), [ctx, group])
  // Every item is the tool's own renderer, so a command keeps its output on an edit and a read on its file.
  const items = useMemo(
    () =>
      group.refs.flatMap((ref) => {
        const content = contents.get(ref.messageID)?.get(ref.partID)
        return content?.type === "tool" ? [{ ref, content }] : []
      }),
    [contents, group],
  )
  const live = items.some((item) => running(item.content))
  // The entry opens itself while something runs, and stays open once it settles so the output stays in place.
  const [openedLive, setOpenedLive] = useState(false)
  useEffect(() => {
    if (live) setOpenedLive(true)
  }, [live])
  const disclosureKey = `commands:${group.key}`
  const open = ctx.disclosure.value(disclosureKey) ?? (live || openedLive)
  const toggle = () => {
    ctx.disclosure.set(disclosureKey, !open)
    props.onSizeChange?.()
  }
  return (
    <div
      data-component="commands-group"
      data-timeline-part-ids={group.refs.map((ref) => ref.partID).join(",")}
      className="w-full min-w-0"
    >
      <button
        type="button"
        data-slot="commands-group-trigger"
        className="group flex items-center gap-1.5 text-13-regular leading-text-compact text-v2-text-text-faint hover:text-v2-text-text-base"
        aria-expanded={open}
        onClick={toggle}
      >
        <Icon name="terminal" size="small" />
        <span>
          <TextShimmer text={ctx.i18n.t("ui.messagePart.commands.label")} active={live} />
        </span>
        {/* The disclosure arrow keeps its slot so revealing it never shifts the label. */}
        <span
          data-slot="commands-group-disclosure"
          data-open={open ? "" : undefined}
          className="flex w-3 shrink-0 items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 data-[open]:opacity-100"
        >
          <Icon
            name="chevron-right"
            size="small"
            className={open ? "rotate-90 transition-transform" : "transition-transform"}
          />
        </span>
      </button>
      <div
        data-slot="commands-group-content"
        data-open={open ? "" : undefined}
        aria-hidden={!open}
        className={clsx(
          "grid transition-[grid-template-rows] duration-[160ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
          { "[grid-template-rows:1fr]": open, "[grid-template-rows:0fr]": !open },
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div data-slot="commands-group-list" className="mt-1 flex w-full min-w-0 flex-col gap-1 pl-5">
            {items.map((item) => (
              <CommandItem
                key={item.ref.partID}
                item={item}
                disclosureKey={disclosureKey}
                disclosure={ctx.disclosure}
                running={running(item.content)}
                defaultOpen={ctx.contentDefaultOpen(item.content) === true}
                onSizeChange={props.onSizeChange}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/** One command in a folded group: it opens itself while it runs and keeps its output in place once it settles. */
function CommandItem(props: {
  item: { ref: PartRef; content: Extract<SessionMessageAssistant["content"][number], { type: "tool" }> }
  disclosureKey: string
  disclosure: { value: (key: string) => boolean | undefined; set: (key: string, open: boolean) => void }
  running: boolean
  defaultOpen: boolean
  onSizeChange?: () => void
}) {
  const [ranLive, setRanLive] = useState(false)
  const itemKey = `${props.disclosureKey}:tool:${props.item.ref.partID}`
  useEffect(() => {
    if (props.running) setRanLive(true)
  }, [props.running])
  return (
    <div data-slot="commands-group-item" data-timeline-part-id={props.item.ref.partID} className="min-w-0">
      <ToolDisplay
        id={props.item.ref.partID}
        tool={props.item.content.name}
        input={currentToolInput(props.item.content)}
        metadata={currentToolMetadata(props.item.content)}
        output={currentToolOutput(props.item.content)}
        error={currentToolError(props.item.content)}
        status={props.item.content.state.status}
        defaultOpen={props.defaultOpen || ranLive}
        open={props.disclosure.value(itemKey)}
        onOpenChange={(open) => props.disclosure.set(itemKey, open)}
        deferContent
        virtualizeDiff={false}
        onContentRendered={props.onSizeChange}
      />
    </div>
  )
}

function running(tool: SessionMessageAssistant["content"][number]) {
  if (tool.type !== "tool") return false
  // A background shell reports `completed` while its metadata still says it is running.
  return (
    tool.state.status === "streaming" ||
    tool.state.status === "running" ||
    ("metadata" in tool.state && tool.state.metadata?.status === "running")
  )
}

function indexGroupContents(ctx: RowContextValue, refs: PartRef[]) {
  const contents = new Map<string, Map<string, SessionMessageAssistant["content"][number]>>()
  for (const ref of refs) {
    const message = ctx.projection.messageByID.get(ref.messageID)
    if (message?.type !== "assistant") continue
    const content = Timeline.resolveContent(message, ref.partID)
    if (!content) continue
    const byPart = contents.get(ref.messageID) ?? new Map()
    byPart.set(ref.partID, content)
    contents.set(ref.messageID, byPart)
  }
  return contents
}

function Frame(props: { row: FramedTimelineRow; grow?: boolean; children: ReactNode }) {
  const ctx = useRow()
  // Solid ran this ref once, at mount. React re-invokes an inline ref on every render, and replaying the entrance
  // animation resets the row to `height: 0` each time, which re-measures and re-renders forever.
  const grew = useRef(false)
  return (
    <div
      ref={(el) => {
        if (!props.grow || !el || grew.current) return
        grew.current = true
        growIn(el)
      }}
      id={Predicate.isTagged(props.row, "UserMessage") ? ctx.anchor?.(props.row.userMessageID) : undefined}
      data-message-id={props.row.userMessageID}
      data-timeline-row={props.row._tag}
      data-timeline-spacing={Predicate.isTagged(props.row, "AssistantPart") ? props.row.spacing : undefined}
      className={clsx({
        "min-w-0 w-full max-w-full": true,
        "md:max-w-session md:mx-auto": ctx.centered,
        "pt-2": Predicate.isTagged(props.row, "AssistantPart") && props.row.spacing === "tool",
        "pt-4": Predicate.isTagged(props.row, "AssistantPart") && props.row.spacing === "content",
        "pt-6": Predicate.isTagged(props.row, "Error"),
      })}
    >
      <div data-component="session-turn" className="min-w-0 w-full relative" style={{ height: "auto" }}>
        {props.children}
      </div>
    </div>
  )
}

function Shell(props: { messageID: string; grouped?: boolean; onSizeChange?: () => void }) {
  const ctx = useRow()
  const value = ctx.projection.messageByID.get(props.messageID)
  const message = value?.type === "shell" ? value : undefined
  const defaultOpen = ctx.timelineDetail
    ? ctx.timelineDetail.shell.details === "expanded"
    : ctx.shellToolDefaultOpen
  // A hidden shell placement removes the row outright; a failed command must not resurface its own text.
  if (!message || ctx.timelineDetail?.shell.placement === "hidden") return null
  return (
    <div data-slot="session-turn-message-container" className={`w-full ${props.grouped ? "" : ctx.space}`}>
      <SessionShellMessage
        message={message}
        defaultOpen={defaultOpen}
        open={ctx.disclosure.value(message.id) ?? (ctx.timelineDetail ? defaultOpen : undefined)}
        onOpenChange={(open) => ctx.disclosure.set(message.id, open)}
        onContentRendered={props.onSizeChange}
      />
    </div>
  )
}

function TurnDiff(props: { row: TimelineRow.TurnDiff; onSizeChange?: () => void }) {
  const ctx = useRow()
  const render = ToolRegistry.render("patch") ?? GenericTool
  // Until the diff loads, list the paths the turn's steps recorded, without change counts.
  const turn = { sessionID: ctx.sessionID, from: props.row.from }
  const diffs = ctx.data.turnDiff?.get(turn)
  const paths = diffs?.map((diff) => diff.file) ?? props.row.files
  const showAllKey = `turn-diff:${props.row.messageID}`
  const showAll = ctx.disclosure.value(showAllKey) === true
  const limit = <T,>(items: readonly T[]) => (showAll ? items : items.slice(0, turnDiffFileLimit))
  const overflow = paths.length > turnDiffFileLimit
  const fileKey = (path: string) => `turn-diff:${props.row.messageID}:file:${path}`
  useEffect(() => {
    ctx.data.turnDiff?.load(turn)
  }, [ctx.data.turnDiff, turn.sessionID, turn.from])
  if (!ctx.data.turnDiff || paths.length === 0) return null
  return (
    <div data-slot="session-turn-diffs" className="flex flex-col gap-2 pt-4">
      <div className="flex h-6 min-w-0 items-center gap-2">
        <span className="text-14-medium text-v2-text-text-base tabular-nums">
          {ctx.i18n.plural("ui.sessionTurn.diffs.changed", paths.length)}
        </span>
        <DiffChanges changes={[...(diffs ?? props.row.stats)]} />
        {overflow && (
          <button
            type="button"
            className="ml-auto text-14-regular text-v2-text-text-accent"
            onClick={() => ctx.disclosure.set(showAllKey, !showAll)}
          >
            {showAll ? ctx.i18n.t("ui.sessionTurn.diffs.showLess") : ctx.i18n.t("ui.sessionTurn.diffs.showAll")}
          </button>
        )}
      </div>
      {createElement(render, {
        tool: "patch",
        input: {},
        metadata: {
          files: limit(diffs ?? []),
        },
        pendingFiles: diffs ? undefined : limit(props.row.files),
        status: "completed",
        fileOpen: (path: string) => ctx.disclosure.value(fileKey(path)),
        onFileOpenChange: (path: string, open: boolean) => ctx.disclosure.set(fileKey(path), open),
        deferContent: true,
        virtualizeDiff: false,
        onContentRendered: props.onSizeChange,
      })}
    </div>
  )
}

// A run's messages sit as close as the iOS app's (4 px); the gap springs open as a message leaves.
function TurnGap(props: { messageID: string }) {
  const ctx = useRow()
  const element = useRef<HTMLDivElement>(null)
  const joined = ctx.runs.get(props.messageID)
  springStyle(
    () => element.current ?? undefined,
    () => ({
      height: joined?.above ? 4 : 16,
    }),
    (el, value) => {
      el.style.height = `${value.height}px`
    },
    // Closing up as a message joins is instant; the joining message grows in instead.
    {
      ...userRunSpring,
      snap: () => !!joined?.above,
    },
  )
  return (
    <div
      ref={element}
      data-timeline-row="TurnGap"
      aria-hidden="true"
      style={{ height: joined?.above ? "4px" : "16px" }}
    />
  )
}

function LimitRow(props: { row: TimelineRow.Error }) {
  const ctx = useRow()
  const kind = props.row.kind
  const usage = useMemo(() => {
    if (kind !== "free-limit" && kind !== "go-limit") return
    const keys =
      kind === "go-limit"
        ? ({ title: "ui.sessionTurn.goLimit.title", lineReset: "ui.sessionTurn.goLimit.lineReset" } as const)
        : ({ title: "ui.sessionTurn.freeLimit.title", lineReset: "ui.sessionTurn.freeLimit.lineReset" } as const)
    const at = props.row.resetAt
    if (at === undefined || !Number.isFinite(at) || Number.isNaN(new Date(at).getTime()))
      return ctx.i18n.t(keys.title)
    const now = Date.now()
    const sameDay = new Date(at).toDateString() === new Date(now).toDateString() && at - now < 86_400_000
    const time = new Intl.DateTimeFormat(
      ctx.i18n.locale(),
      sameDay ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" },
    ).format(at)
    return ctx.i18n.t(keys.lineReset, { time })
  }, [kind, props.row.resetAt, ctx.i18n])
  // A budget pauses paid models, or only the ones it covers, until it resets at the start of a month.
  const budget = useMemo(() => {
    if (kind !== "budget-limit" && kind !== "model-budget-limit") return
    const at = props.row.resetAt
    const time =
      at === undefined
        ? undefined
        : new Intl.DateTimeFormat(ctx.i18n.locale(), {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            timeZoneName: "shortOffset",
          }).format(at)
    if (kind === "budget-limit")
      return {
        text: time
          ? ctx.i18n.t("ui.sessionTurn.budgetLimit.all", { time })
          : ctx.i18n.t("ui.sessionTurn.budgetLimit.allUntilReset"),
        action: ctx.i18n.t("ui.sessionTurn.budgetLimit.useFreeModel"),
      }
    return {
      text: time
        ? ctx.i18n.t("ui.sessionTurn.budgetLimit.models", { time })
        : ctx.i18n.t("ui.sessionTurn.budgetLimit.modelsUntilReset"),
      action: ctx.i18n.t("ui.sessionTurn.budgetLimit.switchModel"),
    }
  }, [kind, props.row.resetAt, ctx.i18n])
  return (
    <Frame row={props.row}>
      <div data-slot="session-turn-message-container" className={`w-full ${ctx.space}`}>
        {budget ? (
          <div
            role="status"
            className="text-[15px] font-[400] leading-text-compact tracking-[-0.04px] text-v2-text-text-muted"
          >
            {budget.text}
            {ctx.actions?.chooseModel && (
              <>
                <span aria-hidden="true">{" · "}</span>
                <button
                  type="button"
                  className="font-[530] text-v2-text-text-base hover:underline focus-visible:underline focus-visible:outline-none"
                  onClick={() => ctx.actions?.chooseModel?.()}
                >
                  {budget.action}
                </button>
              </>
            )}
          </div>
        ) : usage ? (
          <div
            role="status"
            className="text-[15px] font-[400] leading-text-compact tracking-[-0.04px] text-v2-text-text-muted"
          >
            {usage}
          </div>
        ) : null}
      </div>
    </Frame>
  )
}

function Notice(props: { messageID: string; grouped?: boolean; wake?: boolean }) {
  const ctx = useRow()
  const inset = props.grouped ? "" : ctx.space
  const message = ctx.projection.messageByID.get(props.messageID)
  const compaction = message?.type === "compaction" ? message : undefined
  const compactionError = compaction?.status === "failed" ? unwrapErrorMessage(compaction.error.message) : ""
  const moved = message?.type === "location-switched" ? message : undefined
  const model = (() => {
    if (message?.type !== "model-switched") return undefined
    const match = ctx.data.store.provider?.all?.get(message.model.providerID)
    const variantOnly =
      message.previous?.providerID === message.model.providerID && message.previous.id === message.model.id
    const variant = message.model.variant ?? "default"
    return {
      providerID: message.model.providerID,
      variant: variantOnly ? undefined : message.model.variant,
      label: variantOnly
        ? variant === "default"
          ? ctx.i18n.t("ui.sessionTimeline.notice.variantDefault")
          : ctx.i18n.t("ui.sessionTimeline.notice.variantSwitched", { variant })
        : ctx.i18n.t("ui.sessionTimeline.notice.modelSwitched", {
            model: match?.models?.[message.model.id]?.name ?? message.model.id,
          }),
    }
  })()

  // A background wake that opened its own turn carries its report: the call it interrupts sits far above (often
  // folded), so the notice reads as an expandable completion block with the command and the captured output,
  // matching the tool row that started the job.
  const report = (() => {
    if (!props.wake || message?.type !== "synthetic") return undefined
    const source = message.metadata?.source
    if (source !== "shell" && source !== "subagent") return undefined
    const summary = noticeOf(ctx, message)
    const state = message.metadata?.state
    const outcome: Outcome = state === "error" || state === "cancelled" ? state : "completed"
    return {
      title: summary?.label ?? "",
      subtitle: summary?.data,
      command: source === "shell" ? message.description : undefined,
      output: noticeBody(message),
      icon: source === "shell" ? ("console" as const) : ("task" as const),
      outcome,
    }
  })()
  const content = message && !report ? noticeOf(ctx, message) : undefined
  const childID = (() => {
    if (message?.type !== "synthetic" || message.metadata?.source !== "subagent") return undefined
    const id = message.metadata.childID
    if (Predicate.isString(id) && id) return id
  })()
  const href = childID ? ctx.data.sessionHref?.(childID) : undefined
  // A finished background shell jumps to its call, as its activity pill does.
  const shellID = (() => {
    if (!ctx.revealPart || message?.type !== "synthetic" || message.metadata?.source !== "shell") return undefined
    const id = message.metadata.shellID
    if (Predicate.isString(id) && id) return id
  })()
  const clickable = !!shellID || !!(childID && (ctx.data.navigateToSession || href))
  const open = () => {
    if (shellID) {
      ctx.revealPart?.(shellID)
      return
    }
    if (childID) ctx.data.navigateToSession?.(childID)
  }
  const navigate = (event: React.MouseEvent) => {
    if (!shellID && (!childID || !ctx.data.navigateToSession)) return
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    open()
  }
  const navigateKey = (event: React.KeyboardEvent) => {
    if (!clickable || href) return
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    open()
  }
  return (
    <>
      {report && (
        <div
          data-slot="session-timeline-notice"
          data-wake="true"
          data-outcome={report.outcome}
          className={`w-full ${props.grouped ? "" : ctx.space}`}
        >
          <BasicTool
            icon={report.icon}
            hasContent
            compact
            rail={false}
            defaultOpen={false}
            open={ctx.disclosure.value(props.messageID)}
            onOpenChange={(open) => ctx.disclosure.set(props.messageID, open)}
            trigger={{
              title: report.title,
              titleClass: outcomeNoticeColor(report.outcome),
              subtitle: report.subtitle,
            }}
            onSubtitleClick={clickable ? open : undefined}
          >
            <ConsoleOutput command={report.command} output={report.output} />
          </BasicTool>
        </div>
      )}
      {compaction && (
        <div data-slot="session-turn-message-container" className={`w-full ${inset}`}>
          <div data-slot="session-turn-compaction">
            <SessionCompactionMessage message={compaction} error={compactionError} />
          </div>
        </div>
      )}
      {moved ? (
        <div data-slot="session-timeline-notice" data-type="location-switched" className={`w-full py-2 ${inset}`}>
          <TimelineSeparator
            label={ctx.i18n.t("ui.sessionTimeline.notice.movedTo")}
            value={moved.location.directory}
            tooltip={ctx.i18n.t("ui.sessionTimeline.notice.movedTooltip")}
          />
        </div>
      ) : model ? (
        <div data-slot="session-timeline-notice" data-type="model-switched" className={`w-full py-2 ${inset}`}>
          <TimelineSeparator label={model.label} providerID={model.providerID} variant={model.variant} />
        </div>
      ) : content ? (
        content.items?.length ? (
          <div data-slot="session-timeline-notice" className={`w-full py-1 ${inset}`}>
            <div className="flex min-h-5 min-w-0 items-center gap-2 overflow-hidden">
              <bdi
                dir="auto"
                className="shrink-0 text-[15px] font-[530] leading-text-compact tracking-[-0.04px] text-v2-text-text-faint"
              >
                {content.label}
              </bdi>
              {content.items.map((item, index) => (
                <bdi
                  key={index}
                  dir="auto"
                  className="min-w-0 truncate text-[15px] font-[400] leading-text-compact tracking-[-0.04px] text-v2-text-text-faint"
                >
                  {item}
                </bdi>
              ))}
            </div>
          </div>
        ) : (
          <NoticeLine
            href={href}
            outcome={content.outcome}
            icon={content.icon}
            label={content.label}
            data={content.data}
            agentSwitched={message?.type === "agent-switched"}
            clickable={clickable}
            role={clickable && !href ? (shellID ? "button" : "link") : undefined}
            grouped={!!props.grouped}
            inset={inset}
            onClick={navigate}
            onKeyDown={navigateKey}
          />
        )
      ) : null}
    </>
  )
}

function NoticeLine(props: {
  href: string | undefined
  outcome: Outcome | undefined
  icon: string | undefined
  label: string
  data: string | undefined
  agentSwitched: boolean
  clickable: boolean
  role: "button" | "link" | undefined
  grouped: boolean
  inset: string
  onClick: (event: React.MouseEvent) => void
  onKeyDown: (event: React.KeyboardEvent) => void
}) {
  const className = clsx(
    `block w-full truncate ${props.grouped ? "py-1" : "pt-3 pb-1"} text-13-regular leading-text-compact text-v2-text-text-faint ${props.inset}`,
    { "cursor-pointer hover:text-v2-text-text-base": props.clickable },
  )
  const children = (
    <>
      {props.icon && (
        <Icon
          name={props.icon as "warning" | "circle-ban-sign"}
          size="normal"
          className={`inline-block align-top me-1.5 ${outcomeNoticeColor(props.outcome)}`}
        />
      )}
      <bdi
        dir="auto"
        className={clsx(`font-[530] ${outcomeNoticeColor(props.outcome)}`, {
          "text-v2-text-text-faint": props.agentSwitched,
        })}
      >
        {props.label}
      </bdi>
      {props.data && (
        <span className={clsx({ "ms-2": props.agentSwitched })}>
          {!props.agentSwitched && " · "}
          <bdi dir="auto">{props.data}</bdi>
        </span>
      )}
    </>
  )
  if (props.href) return <a data-slot="session-timeline-notice" data-outcome={props.outcome} className={className} href={props.href} onClick={props.onClick}>{children}</a>
  return (
    <div
      data-slot="session-timeline-notice"
      data-outcome={props.outcome}
      className={className}
      role={props.role}
      tabIndex={props.role ? 0 : undefined}
      onClick={props.onClick}
      onKeyDown={props.onKeyDown}
    >
      {children}
    </div>
  )
}

type NoticeContent = {
  label: string
  data?: string
  items?: string[]
  outcome?: Outcome
  icon?: Outcome extends never ? never : string
}

/** The line a message contributes on its own; messages that say nothing return undefined. */
function noticeOf(ctx: RowContextValue, message: SessionMessageInfo): NoticeContent | undefined {
  // Instruction keys are stable identifiers; show the ones that name a known source instead of the raw key.
  const sourceLabel = (key: string) =>
    key === "core/project" ? ctx.i18n.t("ui.sessionTimeline.notice.instructionSource.project") : key

  // A reminder is wrapped in an English tag that must never reach the reader. The body is already localized.
  const reminderFirstLine = (value: string | undefined) => {
    const text = value?.trim()
    const body = text ? /^<system-reminder>([\s\S]*?)<\/system-reminder>$/.exec(text)?.[1]?.trim() : undefined
    return body
      ?.split("\n")
      .find((line) => line.trim())
      ?.trim()
  }
  if (message.type === "agent-switched")
    return {
      label: ctx.i18n.t("ui.sessionTimeline.notice.agentChanged"),
      data: message.previous
        ? `${capitalizeAgent(message.previous)} → ${capitalizeAgent(message.agent)}`
        : capitalizeAgent(message.agent),
    }
  if (message.type === "model-switched") return undefined
  if (message.type === "skill") return { label: ctx.i18n.t("ui.tool.skill"), data: message.name }
  if (message.type === "system") {
    const sources = Array.isArray(message.metadata?.instructionSources)
      ? message.metadata.instructionSources.filter(Predicate.isString)
      : undefined
    if (message.metadata?.notice === "instructions" && sources?.length)
      return { label: ctx.i18n.t("ui.sessionTimeline.notice.instructionsUpdated"), items: sources.map(sourceLabel) }
    const prefix = "Instructions updated: "
    if (message.description?.startsWith(prefix)) {
      const keys = message.description
        .slice(prefix.length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
      return { label: ctx.i18n.t("ui.sessionTimeline.notice.instructionsUpdated"), items: keys.map(sourceLabel) }
    }
    const reminder = reminderFirstLine(message.description ?? message.text)
    if (reminder) return { label: ctx.i18n.t("ui.sessionTimeline.notice.systemReminder"), data: reminder }
    return { label: message.description ?? message.text }
  }
  if (message.type !== "synthetic") return undefined
  if (message.metadata?.notice === "restart") return { label: ctx.i18n.t("ui.sessionTimeline.notice.restart") }
  if (message.description === "Continuing after restart")
    return { label: ctx.i18n.t("ui.sessionTimeline.notice.restart") }
  const source = message.metadata?.source
  if (source === "subagent" || source === "shell") {
    const agent = message.metadata?.agent
    const actor =
      source === "shell"
        ? ctx.i18n.t("ui.tool.shell")
        : ((Predicate.isString(agent) ? taskAgentName(agent, ctx.data.store.agent) : undefined) ??
          ctx.i18n.t("ui.tool.agent.default"))
    const state = message.metadata?.state
    const outcome: Outcome = state === "error" || state === "cancelled" ? state : "completed"
    return {
      label: ctx.i18n.t(outcomeNoticeKey(outcome), { actor }),
      data: message.description,
      outcome,
      icon: outcomeNoticeIcon(outcome),
    }
  }
  const reminder = reminderFirstLine(message.description ?? message.text)
  if (reminder) return { label: ctx.i18n.t("ui.sessionTimeline.notice.systemReminder"), data: reminder }
  return { label: message.description ?? message.text }
}

function capitalizeAgent(agent: string) {
  return agent.slice(0, 1).toUpperCase() + agent.slice(1)
}
function outcomeNoticeIcon(outcome: Outcome) {
  if (outcome === "error") return "warning"
  if (outcome === "cancelled") return "circle-ban-sign"
}
function outcomeNoticeColor(outcome: Outcome | undefined) {
  if (!outcome) return ""
  if (outcome === "error") return "text-v2-state-fg-danger"
  if (outcome === "cancelled")
    return "text-[var(--v2-yellow-900)] [[data-color-scheme=dark]_&]:text-v2-state-fg-warning"
  return "text-v2-text-text-code-accent"
}
function outcomeNoticeKey(state: string | undefined) {
  if (state === "error") return "ui.sessionTimeline.notice.failed"
  if (state === "cancelled") return "ui.sessionTimeline.notice.cancelled"
  return "ui.sessionTimeline.notice.finished"
}

// Wake reports arrive wrapped in the tag the core notification builds (see shell/result.ts). The command attribute can
// embed `>` (as in `2>&1`), so the body is cut between the opening tag and its closing pair rather than re-parsing
// attributes; the command text comes from the description.
function noticeBody(message: { text?: string }) {
  const raw = message.text?.trim() ?? ""
  const match = /^<(shell|subagent)\b(?:\s+[\w-]+="[^"]*")*\s*>([\s\S]*)<\/\1>$/.exec(raw)
  return (match?.[2] ?? raw).trim()
}

/** Brings a freshly sent or auto-delivered prompt in: the row grows from nothing while its content eases up into
    place and fades in, so a message joins the timeline instead of appearing. */
function growIn(el: HTMLElement) {
  if (prefersReducedMotion()) return
  const spring = Spring.fromDuration(0, {
    duration: 0.24,
    bounce: 0,
  })
  const content = el.firstElementChild
  let natural = 0
  el.style.height = "0px"
  el.style.overflow = "clip"
  el.toggleAttribute("data-timeline-grow", true)
  // The slide eases in with the height rather than racing it, so the text lands as the row finishes opening instead
  // of fading up inside a clipped edge.
  if (content instanceof HTMLElement)
    enter(content, {
      y: 6,
      duration: 260,
      easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    })
  frameLoop.addMeasured(
    () => {
      natural = content instanceof HTMLElement ? content.offsetHeight : 0
    },
    (dt) => {
      if (!el.isConnected) return true
      spring.set(natural)
      const height = spring.step(dt)
      if (!spring.resting) {
        el.style.height = `${height}px`
        return true
      }
      el.style.height = ""
      el.style.overflow = ""
      el.toggleAttribute("data-timeline-grow", false)
      return false
    },
  )
}
