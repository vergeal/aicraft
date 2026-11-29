/** @jsxImportSource react */
import { ComponentProps, JSX, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { useMediaQuery } from "../hooks/use-media-query"
import { useData } from "../context"
import { useDialog } from "@aicraft/ui/context/dialog"
import { useI18n } from "@aicraft/ui/context/i18n"
import { hasMarkdownSyntax, Markdown } from "../components/markdown"
import { LinkedText } from "../components/linked-text"
import { HighlightedText } from "../components/highlighted-text"
import { useSources } from "../context/sources"
import { SourcesChip } from "../sources/sources-chip"
import type { TurnSources } from "../sources/sources"
import { ImagePreview } from "@aicraft/ui/image-preview"
import { getFilename } from "@aicraft/util/path"
import { AttachmentCard } from "./attachment-card"
import { CommentCard, commentCardTarget, quoteTooltip } from "./comment-card"
import { TimelineSeparator } from "../components/timeline-separator"
import { Tooltip } from "@aicraft/ui/tooltip"
import { IconButton } from "@aicraft/ui/icon-button"
import { Icon } from "@aicraft/ui/icon"
import { Button } from "@aicraft/ui/button"
import { TextReveal } from "@aicraft/ui/text-reveal"
import { TextShimmer } from "@aicraft/ui/text-shimmer"
import { BasicTool } from "../components/basic-tool"
import { createDisclosure } from "../components/disclosure"
import { reasoningHeading } from "../timeline/projection"
import { Card } from "@aicraft/ui/card"
import { springStyle } from "@aicraft/ui/motion/solid"
import { userRunSpring, type UserRun } from "../timeline/user-runs"
import type {
  PromptAttachment,
  SessionMessageAssistant,
  SessionMessageAssistantReasoning,
  SessionMessageCompaction,
  SessionMessageUser,
} from "@aicraft/client/promise"
import type { SessionUserActions, SessionUserAttachmentReference, SessionUserComment } from "../actions"
import { agentLabel } from "./agent-label"
import { isInterruptedError } from "../timeline/turn-phase-machine"
import { attached, typeLabel } from "../components/message-file"
import { UserMessageActions } from "./user-message-actions"
import { writeClipboard } from "../components/markdown-clipboard"

export { writeClipboard }

type MetaItem = {
  label: string
  variant?: boolean
}

// The variant follows the model name without a separator, so the model leads.
function modelItems(data: ReturnType<typeof useData>, model: SessionMessageAssistant["model"]): MetaItem[] {
  const name = data.store.provider?.all?.get(model.providerID)?.models?.[model.id]?.name ?? model.id
  if (!model.variant || model.variant === "default")
    return [
      {
        label: name,
      },
    ]
  return [
    {
      label: name,
    },
    {
      label: model.variant[0]?.toUpperCase() + model.variant.slice(1),
      variant: true,
    },
  ]
}

function sameModel(a: SessionMessageAssistant["model"], b: SessionMessageAssistant["model"]) {
  return a.providerID === b.providerID && a.id === b.id && (a.variant ?? "default") === (b.variant ?? "default")
}

function MetaItems(props: {
  items: MetaItem[]
  slot: "user-message" | "text-part"
}) {
  return props.items.map((item, index) => (
    <span key={`${index}:${item.label}`} data-slot={`${props.slot}-meta-group`}>
      {index > 0 && !item.variant && (
        <span data-slot={`${props.slot}-meta-separator`} aria-hidden="true">
          {"\u00B7"}
        </span>
      )}
      <span
        data-slot={`${props.slot}-meta-item`}
        data-variant={item.variant ? "" : undefined}
        dir={props.slot === "text-part" ? "auto" : undefined}
      >
        {item.label}
      </span>
    </span>
  ))
}

function MessageActionButton(
  props: Pick<ComponentProps<"button">, "disabled" | "onMouseDown" | "onClick" | "aria-label"> & {
    icon: "check" | "copy" | "reset" | "fork" | "arrow-down-to-line" | "outline-trash"
    label: JSX.Element
    size?: "small" | "normal"
  },
) {
  const icon = props.icon === "copy" ? "outline-copy" : props.icon
  return (
    <Tooltip appearance="compact" value={props.label} placement="top" gutter={4}>
      <IconButton
        icon={<Icon name={icon} size="small" />}
        size={props.size ?? "normal"}
        variant="ghost-muted"
        disabled={props.disabled}
        onMouseDown={props.onMouseDown}
        onClick={props.onClick}
        aria-label={props["aria-label"]}
      />
    </Tooltip>
  )
}

function UserMessageTransition(props: {
  active: boolean
  children: ReactNode
}) {
  return (
    <span
      data-slot="user-message-transition"
      data-active={props.active}
      inert={!props.active}
      aria-hidden={!props.active}
    >
      <span data-slot="user-message-transition-inner">{props.children}</span>
    </span>
  )
}

const TEXT_RENDER_PACE_MS = 24
const TEXT_RENDER_IMMEDIATE = 512
const TEXT_RENDER_SNAP = /[\s.,!?;:)\]]/

function step(size: number) {
  if (size <= 12) return 2
  if (size <= 48) return 4
  if (size <= 96) return 8
  return Math.min(256, Math.ceil(size / 4))
}

function next(text: string, start: number) {
  const end = Math.min(text.length, start + step(text.length - start))
  const max = Math.min(text.length, end + 8)
  for (let i = end; i < max; i++) {
    if (TEXT_RENDER_SNAP.test(text[i] ?? "")) return i + 1
  }
  return end
}

/**
 * Reveals streamed text at a readable pace: the received text is shown in steps, snapping forward when the model pauses
 * long enough that catching up would lag behind it. Text that is not streaming shows at once.
 */
function usePacedValue(text: string, streaming: boolean) {
  const [value, setValue] = useState(text)
  // The pace advances a slice at a time, so the place it reached is state the timer carries between runs.
  const shown = useRef(text)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const sync = (next: string) => {
    shown.current = next
    setValue(next)
  }

  useEffect(() => {
    const clear = () => {
      if (!timer.current) return
      clearTimeout(timer.current)
      timer.current = undefined
    }
    // The whole received text, minus what is already on screen. A shorter or diverged text replaced the stream.
    if (!streaming || !text.startsWith(shown.current) || text.length <= shown.current.length) {
      clear()
      sync(text)
      return
    }
    if (text.length - shown.current.length <= TEXT_RENDER_IMMEDIATE) {
      clear()
      sync(text)
      return
    }
    if (timer.current) return
    const run = () => {
      timer.current = undefined
      if (!text.startsWith(shown.current) || text.length <= shown.current.length) {
        sync(text)
        return
      }
      if (text.length - shown.current.length <= TEXT_RENDER_IMMEDIATE) {
        sync(text)
        return
      }
      const end = next(text, shown.current.length)
      sync(text.slice(0, end))
      if (end < text.length) timer.current = setTimeout(run, TEXT_RENDER_PACE_MS)
    }
    timer.current = setTimeout(run, TEXT_RENDER_PACE_MS)
    return clear
  }, [text, streaming])

  useEffect(() => {
    return () => {
      if (!timer.current) return
      clearTimeout(timer.current)
      timer.current = undefined
    }
  }, [])
  return value
}

function PacedMarkdown(props: {
  text: string
  cacheKey: string
  streaming: boolean
}) {
  const value = usePacedValue(props.text, props.streaming)
  if (!value) return null
  return <Markdown text={value} cacheKey={props.cacheKey} streaming={props.streaming} deferUntilReady />
}

function UserMessageComments(props: {
  comments: SessionUserComment[]
  bounded: boolean
}) {
  const i18n = useI18n()
  const [expanded, setExpanded] = useState(false)
  const comments = props.bounded && !expanded ? props.comments.slice(0, 5) : props.comments
  return (
    <div data-slot="user-message-comments" data-bounded={props.bounded ? "true" : undefined}>
      {comments.map((comment, index) => (
        <CommentCard
          key={index}
          comment={comment.comment ?? ""}
          target={commentCardTarget(comment)}
          title={comment.type === "quote" ? quoteTooltip(comment) : comment.comment || undefined}
          tooltip
          wide
        />
      ))}
      {props.bounded && props.comments.length > 5 && !expanded && (
        <Button size="small" variant="ghost-muted" onClick={() => setExpanded(true)}>
          {i18n.t("ui.common.showMore")}
        </Button>
      )}
    </div>
  )
}

/**
 * One attachment chip or image preview.
 *
 * It is a component of its own because resolving a media reference is async: the read runs in an effect, which cannot
 * live inside the parent's map.
 */
function MessageAttachment(props: {
  file: PromptAttachment
  data: ReturnType<typeof useData>
  actions: ComponentProps<typeof UserMessageActions>["actions"] | undefined
  i18n: ReturnType<typeof useI18n>
  dialog: ReturnType<typeof useDialog>
}) {
  const file = props.file
  const direct = (() => {
    if (file.source?.type === "uri") return file.source.uri
    if ("data" in file && file.data !== undefined) return `data:${file.mime};base64,${file.data}`
    if ("uri" in file && file.uri) return props.data.peekMedia?.(file.uri, file.mime)
    return undefined
  })()
  const [resolved, setResolved] = useState<string | undefined>(() => direct)
  useEffect(() => {
    if (direct !== undefined) {
      setResolved(direct)
      return
    }
    const uri = "uri" in file ? file.uri : undefined
    if (!uri || !props.data.readMedia) {
      setResolved(uri)
      return
    }
    const controller = new AbortController()
    void props.data
      .readMedia(uri, file.mime, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setResolved(loaded)
      })
      .catch(() => {
        if (!controller.signal.aborted) setResolved(undefined)
      })
    return () => controller.abort()
  }, [direct, file, props.data])
  const name = file.name ?? ""
  const title = getFilename(name) || name
  const url = direct ?? resolved
  if (!file.mime.startsWith("image/"))
    return (
      <AttachmentCard
        title={title}
        hover={name}
        clickable={!!props.actions?.openAttachment}
        onClick={() => props.actions?.openAttachment?.(file)}
      >
        {typeLabel(name, file.mime, props.i18n.t("ui.common.file"))}
      </AttachmentCard>
    )
  return (
    <div
      data-slot="user-message-attachment"
      data-type="image"
      data-clickable={url ? "true" : undefined}
      data-placeholder={url ? undefined : "true"}
      onClick={(event) => {
        if (!url) return
        const origin = event.currentTarget
        props.dialog.show(() => <ImagePreview src={url} alt={title} origin={origin} />)
      }}
    >
      {url ? <img data-slot="user-message-attachment-image" src={url} alt={title} /> : null}
    </div>
  )
}

export function CurrentUserMessageDisplay(props: {
  sessionID: string
  message: SessionMessageUser
  text: string
  agent: string
  model: SessionMessageAssistant["model"]
  /** The agent and model the previous prompt chose; a waiting steer names only what it changes. */
  previousSelection?: {
    agent: string
    model: SessionMessageAssistant["model"]
  }
  actions?: SessionUserActions
  comments?: SessionUserComment[]
  references?: SessionUserAttachmentReference[]
  voice?: boolean
  run?: UserRun
  /** Folds a long message to its first lines with a Read more toggle. Omitted, the message always shows in full. */
  fold?: boolean
  /** Whether a folded message is open. The timeline owns it so it survives row recycling. */
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
}) {
  const data = useData()
  const dialog = useDialog()
  const i18n = useI18n()
  const disclosure = createDisclosure({
    open: props.expanded,
    onOpenChange: props.onExpandedChange,
  })
  const expanded = disclosure.open
  const setExpanded = disclosure.setOpen
  const status = props.actions?.pending?.status(props.message.id)
  const pending = status !== undefined && status !== "queued"
  const waiting = status === "steering" || status === "stranded"
  // SAFETY: opted-in reads leave stored files as `media:` refs, a PromptAttachment variant the generated message type
  // does not list.
  const files = useMemo(() => (props.message.files ?? []) as PromptAttachment[], [props.message.files])
  const attachments = useMemo(() => files.filter(attached), [files])
  const references = props.references ?? []
  const pictures = useMemo(() => attachments.filter((file) => file.mime.startsWith("image/")).length, [attachments])
  const inlineFiles = useMemo(() => files.filter((file) => !!file.mention), [files])
  const agents = props.message.agents ?? []
  const skills = props.message.skills ?? []
  const comments = props.comments ?? []

  // Mobile shows the current agent and model in the composer and switch notices, so repeating them per message is noise.
  const mobile = useMediaQuery("(max-width: 767px)")
  const agentItems = useMemo<MetaItem[]>(() => {
    const agent = agentLabel(props.agent, data.agents)
    return agent
      ? [
          {
            label: agent,
          },
        ]
      : []
  }, [props.agent, data.agents])
  // A waiting steer joins the running turn, so its agent and model only say something when it changes them.
  const changedLabels = useMemo(() => {
    const previous = props.previousSelection
    if (!previous) return [...agentItems, ...modelItems(data, props.model)]
    return [
      ...(previous.agent === props.agent ? [] : agentItems),
      ...(sameModel(previous.model, props.model) ? [] : modelItems(data, props.model)),
    ]
  }, [props.previousSelection, props.agent, props.model, agentItems, data])
  const metaLabels = mobile ? [] : waiting ? changedLabels : [...agentItems, ...modelItems(data, props.model)]
  // In a run, only the last message keeps the meta line; the others offer their actions beside the bubble.
  // Bubble corners tighten where two bubbles meet, as in the iOS app's grouped corners.
  const folded = !!props.run?.below && !!props.text
  const meetsAbove =
    !!props.run?.above && !!props.text && attachments.length === 0 && references.length === 0
  const runPose = {
    meta: folded ? 0 : 1,
    top: meetsAbove ? 1 : 0,
    bottom: folded ? 1 : 0,
  }
  // The first paint is the resting pose; the spring's first write lands a frame later, so the attributes start there.
  const restingPose = useMemo(() => runPose, [])
  const root = useRef<HTMLDivElement>(null)
  springStyle(
    () => root.current ?? undefined,
    () => runPose,
    (el, value) => {
      el.style.setProperty("--user-run-meta", `${value.meta}`)
      el.style.setProperty("--user-run-top", `${value.top}`)
      el.style.setProperty("--user-run-bottom", `${value.bottom}`)
      el.toggleAttribute("data-run-meta-hidden", value.meta === 0)
    },
    // Folding a meta line away is instant; the next message's line takes its place as that message grows in.
    {
      ...userRunSpring,
      snap: () => folded,
    },
  )

  // Delivery drops the Pending footer at once rather than fading it like the hover reveal.
  const wasWaiting = useRef(waiting)
  useEffect(() => {
    const before = wasWaiting.current
    wasWaiting.current = waiting
    if (waiting || !before) return
    const element = root.current
    if (!element) return
    element.toggleAttribute("data-delivering", true)
    requestAnimationFrame(() => element.toggleAttribute("data-delivering", false))
  }, [waiting])

  const actions = (
    <UserMessageActions
      sessionID={props.sessionID}
      messageID={props.message.id}
      createdAt={props.message.time.created}
      pending={pending}
      actions={props.actions}
      text={props.text}
      fullText={props.voice ? props.message.text : undefined}
      fork={false}
    />
  )
  const attachmentsRow =
    attachments.length > 0 || references.length > 0 ? (
      <div data-slot="user-message-attachments" data-pictures={pictures}>
        {references.map((file) => (
          <AttachmentCard key={file.path} title={file.name} hover={file.path}>
            {typeLabel(file.name, file.mime, i18n.t("ui.common.file"))}
          </AttachmentCard>
        ))}
        {attachments.map((attachment) => (
          <MessageAttachment
            key={attachment.source.type === "uri" ? attachment.source.uri : attachment.name}
            file={attachment}
            data={data}
            actions={props.actions}
            i18n={i18n}
            dialog={dialog}
          />
        ))}
      </div>
    ) : null
  const body = props.text ? (
    <div data-slot="user-message-body" data-voice={props.voice ? "true" : undefined}>
      {props.voice && (
        <div data-slot="user-message-voice" role="img" aria-label={i18n.t("ui.message.voice")}>
          <Tooltip appearance="compact" value={<>{i18n.t("ui.message.voice")}</>} placement="top" gutter={4}>
            <Icon name="outline-wave-audio" size="small" />
          </Tooltip>
        </div>
      )}
      <div data-slot="user-message-text" dir="auto" data-comments={comments.length > 0 ? "true" : undefined}>
        {props.fold ? (
          <UserMessageFold
            id={`${props.message.id}-text`}
            text={props.text}
            expanded={expanded}
            onExpandedChange={setExpanded}
          >
            {hasMarkdownSyntax(props.text) ? (
              <Markdown text={props.text} cacheKey={`${props.message.id}:user`} />
            ) : (
              <HighlightedText text={props.text} files={inlineFiles} agents={agents} skills={skills} />
            )}
          </UserMessageFold>
        ) : hasMarkdownSyntax(props.text) ? (
          <Markdown text={props.text} cacheKey={`${props.message.id}:user`} />
        ) : (
          <HighlightedText text={props.text} files={inlineFiles} agents={agents} skills={skills} />
        )}
        {comments.length > 0 && <UserMessageComments comments={comments} bounded />}
      </div>
      {folded && <div data-slot="user-message-run-actions">{actions}</div>}
    </div>
  ) : comments.length > 0 ? (
    <UserMessageComments comments={comments} bounded={false} />
  ) : null
  return (
    <div
      ref={root}
      data-component="user-message"
      data-pending={waiting ? "true" : undefined}
      data-run-folded={folded ? "" : undefined}
      data-run-meta-hidden={restingPose.meta === 0 ? "" : undefined}
      style={
        {
          "--user-run-meta": `${restingPose.meta}`,
          "--user-run-top": `${restingPose.top}`,
          "--user-run-bottom": `${restingPose.bottom}`,
        } as ComponentProps<"div">["style"]
      }
      data-timeline-part-id={props.text ? `${props.message.id}:text:0` : undefined}
    >
      {attachmentsRow}
      {body}
      {/* Like the TUI, a pending steer of only attachments still offers its actions. */}
      {(props.text || attachments.length > 0 || references.length > 0 || comments.length > 0 || pending) && (
        <div data-slot="user-message-copy-wrapper">
          <span data-slot="user-message-meta-wrap">
            <span data-slot="user-message-meta">
              <UserMessageTransition active={waiting}>
                <span data-slot="user-message-pending">{i18n.t("ui.message.pending")}</span>
                {metaLabels.length > 0 && (
                  <span data-slot="user-message-meta-separator" aria-hidden="true">
                    {"\u00B7"}
                  </span>
                )}
              </UserMessageTransition>
              {metaLabels.length > 0 && (
                <span data-slot="user-message-meta-label">
                  <MetaItems items={metaLabels} slot="user-message" />
                </span>
              )}
            </span>
          </span>
          {actions}
        </div>
      )}
    </div>
  )
}

// The AI Craft iOS app's fold (UserBubbleFold): a message past 12 lines shows its first 8, so a fold always hides at
// least 5 lines and a message just past the limit never folds away a line or two.
const USER_MESSAGE_FOLD = {
  over: 12,
  show: 8,
}

function UserMessageFold(props: {
  id: string
  text: string
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  children: ReactNode
}) {
  const i18n = useI18n()
  // Hard line breaks are a floor on the laid-out lines, so most long messages fold before the row is first measured.
  const [lines, setLines] = useState(props.text.trimEnd().split("\n").length)
  const long = lines > USER_MESSAGE_FOLD.over
  const folded = long && !props.expanded
  const content = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)

  // The text is laid out whole and clipped, so its own height is the measure at any width.
  useEffect(() => {
    const element = content.current
    if (!element) return
    const measure = () => {
      // A cached tab's timeline is detached while hidden and measures 0.
      if (!element.isConnected || element.offsetHeight === 0) return
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight) || 20
      setLines(Math.round(element.offsetHeight / lineHeight))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [props.text])

  // Opening grows the row downward, so its top stays put. Closing a message whose top is scrolled above the screen
  // would leave the reader past its end, so then the toggle stays where it was pressed.
  const flip = () => {
    const opening = !props.expanded
    const button = toggle.current
    const element = content.current
    const scroller = button ? scrollParent(button) : undefined
    const above = !!element && !!scroller && element.getBoundingClientRect().top < viewportTop(scroller)
    const before = button?.getBoundingClientRect().top
    props.onExpandedChange(opening)
    if (opening || !above || before === undefined || !button || !scroller) return
    const moved = before - button.getBoundingClientRect().top
    if (moved > 1) scroller.scrollTop -= moved
  }
  return (
    <>
      <div
        id={props.id}
        data-slot="user-message-fold"
        data-folded={folded ? "" : undefined}
        style={{ maxHeight: folded ? `${USER_MESSAGE_FOLD.show}lh` : undefined }}
      >
        <div ref={content}>{props.children}</div>
      </div>
      {long && (
        <button
          ref={toggle}
          type="button"
          data-slot="user-message-fold-toggle"
          aria-expanded={props.expanded}
          aria-controls={props.id}
          onClick={flip}
        >
          <span>{props.expanded ? i18n.t("ui.message.showLess") : i18n.t("ui.message.readMore")}</span>
          <Icon name="chevron-down" size="small" />
        </button>
      )}
    </>
  )
}

function viewportTop(scroller: Element) {
  return scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top
}

function scrollParent(element: HTMLElement) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY
    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) return node
  }
  return document.scrollingElement
}

/** A compaction the server admitted but has not started, drawn as the divider a started one opens with. */
export function SessionCompactionQueued() {
  const i18n = useI18n()
  return (
    <div data-component="session-compaction-message">
      <CompactionDivider label={i18n.t("ui.messagePart.compaction.queued")} />
    </div>
  )
}

function CompactionDivider(props: {
  label: string
}) {
  return (
    <div className="py-2">
      <TimelineSeparator label={props.label} />
    </div>
  )
}

export function SessionCompactionMessage(props: {
  message: SessionMessageCompaction
  error: string
}) {
  const i18n = useI18n()
  const data = useData()
  const summary = props.message.status === "failed" ? "" : props.message.summary
  const messageError = (() => {
    if (props.message.status !== "failed") return ""
    if (props.message.error.type === "aborted" || props.message.error.type === "compaction.interrupted") return ""
    return props.error
  })()
  const compact = useMemo(
    () =>
      new Intl.NumberFormat(i18n.locale(), {
        notation: "compact",
        maximumFractionDigits: 1,
      }),
    [i18n],
  )
  // Usage of the compaction request itself; the resulting context size only shows on the next assistant step.
  const usage = (() => {
    if (props.message.status === "running" || !props.message.tokens) return ""
    const tokens = props.message.tokens
    const input = tokens.input + tokens.cache.read + tokens.cache.write
    const output = tokens.output + tokens.reasoning
    if (input + output <= 0) return ""
    return i18n.t("ui.messagePart.compaction.usage", {
      input: compact.format(input),
      output: compact.format(output),
    })
  })()
  const outcome = (() => {
    if (props.message.status !== "failed")
      return props.message.status === "completed" && props.message.native?.messages
        ? "ui.messagePart.providerCompaction"
        : "ui.messagePart.compaction"
    if (props.message.error.type === "aborted") return "ui.messagePart.compaction.cancelled"
    if (props.message.error.type === "compaction.interrupted") return "ui.messagePart.compaction.interrupted"
    return "ui.messagePart.compaction.failed"
  })()
  const label = [i18n.t(outcome), usage].filter(Boolean).join(" · ")
  if (!data.backgroundCompaction || props.message.reason === "manual" || props.message.status === "failed")
    return (
      <div data-component="session-compaction-message">
        <CompactionDivider label={i18n.t("ui.messagePart.compaction.started")} />
        {summary.trim() && (
          <div data-component="text-part" data-timeline-part-id={props.message.id}>
            <div data-slot="text-part-body">
              <PacedMarkdown
                text={summary}
                cacheKey={props.message.id}
                streaming={props.message.status === "running"}
              />
            </div>
          </div>
        )}
        {props.message.status === "running" && (
          <div role="status" className="py-2">
            <BasicTool
              icon="archive"
              trigger={{
                title: i18n.t("ui.messagePart.compaction.running"),
              }}
              status="running"
              locked
              hideDetails
            />
          </div>
        )}
        {props.message.status !== "running" && (
          <div className="py-2">
            <TimelineSeparator label={label} />
          </div>
        )}
        {messageError && (
          <Card variant="error" className="error-card">
            <LinkedText text={messageError} />
          </Card>
        )}
      </div>
    )
  return (
    <QuietCompaction
      id={props.message.id}
      created={props.message.time.created}
      running={props.message.status === "running"}
      summary={summary}
      usage={usage}
    />
  )
}

/**
 * An automatic compaction, drawn as one divider that reads Compacting, then Compacted. Its height never changes, and
 * clicking it opens the summary.
 */
function QuietCompaction(props: {
  id: string
  created: number
  running: boolean
  summary: string
  usage: string
}) {
  const i18n = useI18n()
  const [open, setOpen] = useState(false)
  // A new one waits out the grace (400 ms, matched in session-compaction.css) before showing Compacting; one that
  // ends inside it, as a precomputed summary does, only fades in as Compacted. One already running or finished when
  // the history loads shows without an entrance.
  const mounted = useRef(performance.now())
  const age = Date.now() - props.created
  const [enter, setEnter] = useState<"grace" | "now" | undefined>(
    props.running ? (age < 400 ? "grace" : undefined) : age < 1_000 ? "now" : undefined,
  )
  const expandable = !props.running && !!props.summary.trim()
  const label = useMemo(
    () => splitEnding(i18n.t("ui.messagePart.compaction.running"), i18n.t("ui.messagePart.compaction.done")),
    [i18n],
  )
  useEffect(() => {
    if (props.running || enter !== "grace") return
    if (performance.now() - mounted.current < 400) return
    setEnter("now")
  }, [props.running, enter])
  return (
    <div data-component="session-compaction-message" data-quiet="" data-enter={enter}>
      <div className="py-2">
        <button
          type="button"
          data-slot="session-compaction-divider"
          data-state={props.running ? "running" : "done"}
          className="flex h-8 w-full items-center gap-3 text-v2-text-text-faint"
          disabled={!expandable}
          aria-busy={props.running}
          aria-expanded={expandable ? open : undefined}
          aria-controls={expandable && open ? `${props.id}-summary` : undefined}
          aria-label={props.running ? label.running : label.done}
          onClick={() => setOpen((value) => !value)}
        >
          <span data-slot="session-compaction-line" data-side="start" className="h-px min-w-0 flex-1">
            <span data-slot="session-compaction-light" />
          </span>
          <span
            data-slot="session-compaction-label"
            className="relative flex shrink-0 whitespace-nowrap text-[15px] font-[400] leading-text-compact tracking-[-0.04px]"
          >
            <span>{label.stem}</span>
            <span data-slot="session-compaction-ending" className="grid justify-items-start">
              <span data-slot="session-compaction-running">{label.ending.running}</span>
              <span data-slot="session-compaction-done">{label.ending.done}</span>
            </span>
            <span data-slot="session-compaction-glint" aria-hidden="true">
              <span data-slot="session-compaction-glint-stem">{label.stem}</span>
              <span data-slot="session-compaction-glint-ending">{label.ending.running}</span>
            </span>
          </span>
          <span data-slot="session-compaction-line" data-side="end" className="h-px min-w-0 flex-1">
            <span data-slot="session-compaction-light" />
          </span>
        </button>
      </div>
      {expandable && open && (
        <div id={`${props.id}-summary`} data-slot="session-compaction-summary">
          <div data-component="text-part" data-timeline-part-id={props.id}>
            <div data-slot="text-part-body">
              <PacedMarkdown text={props.summary} cacheKey={props.id} streaming={false} />
            </div>
          </div>
          {props.usage && (
            <div className="mt-2 text-[15px] leading-text-compact text-v2-text-text-faint tabular-nums">{props.usage}</div>
          )}
        </div>
      )}
    </div>
  )
}

/** Splits Compacting and Compacted at their shared stem, so only the ending changes when the compaction ends. */
function splitEnding(running: string, done: string) {
  const chars = [...running]
  const others = [...done]
  const at = chars.findIndex((char, index) => char !== others[index])
  const stem = chars.slice(0, at === -1 ? chars.length : at).join("")
  return {
    running,
    done,
    stem,
    ending: {
      running: running.slice(stem.length),
      done: done.slice(stem.length),
    },
  }
}

export function AssistantTextContent(props: {
  id: string
  text: string
  message: SessionMessageAssistant
  showCopy: boolean
  /** Starts a new session whose history ends after this reply. */
  onFork?: () => void
  turnDurationMs?: number | null
  turnTokensPerSecond?: number
  /** The finished turn's web searches and fetches, shown as a chip in its footer. */
  sources?: TurnSources
  onOpenSources?: () => void
}) {
  const data = useData()
  const i18n = useI18n()
  const sourcesHost = useSources()
  const numfmt = useMemo(() => new Intl.NumberFormat(i18n.locale()), [i18n])
  // A footer that arrives after the reply rendered belongs to a turn that just finished, so its chip fades in.
  const [rendered, setRendered] = useState(false)
  useEffect(() => setRendered(true), [])
  const sources = props.showCopy && sourcesHost?.enabled ? props.sources : undefined
  const interrupted = isInterruptedError(props.message.error)
  const labels = useMemo(() => {
    const agent = agentLabel(props.message.agent, data.agents)
    return [
      ...(agent
        ? [
            {
              label: agent,
            },
          ]
        : []),
      ...modelItems(data, props.message.model),
    ]
  }, [props.message.agent, props.message.model, data])
  const duration = useMemo(() => {
    const completed = props.message.time.completed
    const ms =
      props.turnDurationMs === null
        ? -1
        : props.turnDurationMs !== undefined
          ? props.turnDurationMs
          : completed !== undefined
            ? completed - props.message.time.created
            : -1
    if (!(ms >= 0)) return ""
    const total = Math.round(ms / 1000)
    if (total < 60)
      return i18n.t("ui.message.duration.seconds", {
        count: numfmt.format(total),
      })
    return i18n.t("ui.message.duration.minutesSeconds", {
      minutes: numfmt.format(Math.floor(total / 60)),
      seconds: numfmt.format(total % 60),
    })
  }, [props.turnDurationMs, props.message.time.completed, props.message.time.created, numfmt, i18n])
  // Mobile omits the per-response agent and model; see CurrentUserMessageDisplay.
  const mobile = useMediaQuery("(max-width: 767px)")
  const meta = useMemo(
    () => [
      ...(mobile ? [] : labels),
      ...[duration, interrupted ? i18n.t("ui.message.interrupted") : ""].flatMap((label) =>
        label
          ? [
              {
                label,
              },
            ]
          : [],
      ),
    ],
    [mobile, labels, duration, interrupted, i18n],
  )
  const speed = useMemo(() => {
    if (props.turnTokensPerSecond === undefined) return undefined
    return i18n.t("ui.message.tokensPerSecond", {
      value: new Intl.NumberFormat(i18n.locale(), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(props.turnTokensPerSecond),
    })
  }, [props.turnTokensPerSecond, i18n])
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    if (!(await writeClipboard(props.text))) return
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  if (!props.text) return null
  const copyFooter = (
    <div data-slot="text-part-copy-wrapper" data-interrupted={interrupted ? "" : undefined}>
      <MessageActionButton
        icon={copied ? "check" : "copy"}
        size="small"
        label={<>{copied ? i18n.t("ui.message.copied") : i18n.t("ui.message.copyResponse")}</>}
        onMouseDown={(event) => event.preventDefault()}
        onClick={copy}
        aria-label={copied ? i18n.t("ui.message.copied") : i18n.t("ui.message.copyResponse")}
      />
      {props.onFork && (
        <MessageActionButton
          icon="fork"
          size="small"
          label={<>{i18n.t("ui.message.forkResponse")}</>}
          disabled={props.message.time.completed === undefined}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => props.onFork?.()}
          aria-label={i18n.t("ui.message.forkResponse")}
        />
      )}
      {meta.length > 0 && (
        <span data-slot="text-part-meta">
          <MetaItems items={meta} slot="text-part" />
          {speed && (
            <span data-slot="text-part-meta-speed">
              <span aria-hidden="true">{"\u00B7"}</span>
              <span dir="auto">{speed}</span>
            </span>
          )}
        </span>
      )}
    </div>
  )
  return (
    <div data-component="text-part" data-timeline-part-id={props.id}>
      <div data-slot="text-part-body">
        <PacedMarkdown text={props.text} cacheKey={props.id} streaming={props.message.time.completed === undefined} />
      </div>
      {sources ? (
        <div data-slot="text-part-footer">
          <SourcesChip
            sources={sources}
            icons={sourcesHost?.icons ?? "letters"}
            appear={rendered}
            onOpen={() => props.onOpenSources?.()}
          />
          {copyFooter}
        </div>
      ) : (
        props.showCopy && copyFooter
      )}
    </div>
  )
}

// The reasoning body is a fixed-height frame, so streaming text stays pinned to its newest line unless the
// reader scrolled up inside it.
const REASONING_FOLLOW_DISTANCE = 24

export function AssistantReasoningContent(props: {
  id: string
  content: SessionMessageAssistantReasoning
  streaming: boolean
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onContentRendered?: () => void
}) {
  const i18n = useI18n()
  const heading = props.streaming ? reasoningHeading(props.content.text) : ""
  const [body, setBody] = useState<HTMLDivElement | null>(null)
  // Whether the reader is still at the newest line; a scroll that moves away leaves it, and coming back rejoins.
  const follow = useRef(props.streaming)
  const frame = useRef<number | undefined>(undefined)
  const stick = () => {
    if (frame.current !== undefined) return
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined
      if (follow.current && body) body.scrollTop = body.scrollHeight
    })
  }
  useEffect(() => {
    if (props.streaming) stick()
  }, [props.content.text, props.streaming])
  useEffect(() => {
    if (!body) return
    const track = () => {
      follow.current = body.scrollHeight - body.scrollTop - body.clientHeight <= REASONING_FOLLOW_DISTANCE
    }
    body.addEventListener("scroll", track, {
      passive: true,
    })
    if (props.streaming) body.scrollTop = body.scrollHeight
    return () => body.removeEventListener("scroll", track)
  }, [body, props.streaming])
  useEffect(() => {
    return () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current)
      frame.current = undefined
    }
  }, [])
  const duration = useMemo(() => {
    const time = props.content.time
    if (time?.completed === undefined) return undefined
    const total = Math.max(0, Math.round((time.completed - time.created) / 1000))
    const numfmt = new Intl.NumberFormat(i18n.locale())
    if (total < 60)
      return i18n.t("ui.message.duration.seconds", {
        count: numfmt.format(total),
      })
    return i18n.t("ui.message.duration.minutesSeconds", {
      minutes: numfmt.format(Math.floor(total / 60)),
      seconds: numfmt.format(total % 60),
    })
  }, [props.content.time, i18n])
  return (
    <div data-component="reasoning-part" data-timeline-part-id={props.id}>
      <BasicTool
        icon="mcp"
        status={props.streaming ? "running" : "completed"}
        compact
        hasContent
        allowOpenWhilePending
        hideDetails={!props.content.text.trim()}
        open={props.open}
        defaultOpen={props.defaultOpen}
        onOpenChange={(value) => {
          props.onOpenChange?.(value)
          props.onContentRendered?.()
        }}
        trigger={() => (
          <div data-slot="basic-tool-tool-info-structured">
            <div data-slot="basic-tool-tool-info-main">
              <span data-slot="basic-tool-tool-title">
                <TextShimmer
                  text={i18n.t(props.streaming ? "ui.sessionTurn.status.thinking" : "ui.message.thought")}
                  active={props.streaming}
                />
              </span>
              {props.streaming && !props.open ? (
                <span data-slot="basic-tool-tool-subtitle">
                  <TextReveal text={heading} />
                </span>
              ) : (
                !props.streaming &&
                duration && <span data-slot="basic-tool-tool-subtitle">{duration}</span>
              )}
            </div>
          </div>
        )}
      >
        <div
          ref={setBody}
          data-component="reasoning-content"
          tabIndex={0}
          role="region"
          aria-label={i18n.t("ui.scrollView.ariaLabel")}
        >
          <PacedMarkdown text={props.content.text} cacheKey={props.id} streaming={props.streaming} />
        </div>
      </BasicTool>
    </div>
  )
}
