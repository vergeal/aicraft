/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react"
import { Predicate } from "effect"
import { abort } from "@aicraft/util/abort"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Menu } from "@aicraft/ui/menu"
import { InlineInput } from "@aicraft/ui/inline-input"
import { Keybind } from "@aicraft/ui/keybind"
import { ScrollView } from "@aicraft/ui/scroll-view"
import { useResizeObserver } from "@aicraft/ui/react"
import { SessionTimeline } from "@aicraft/session-ui/timeline"
import { preloadMarkdown } from "@aicraft/session-ui/markdown-cache"
import { Timeline } from "@aicraft/session-ui/timeline/projection"
import type { SessionUserActions } from "@aicraft/session-ui/actions"
import type { BackgroundTask, MountedSession, SessionScreen } from "@aicraft/aix/gui"
import { PluginSlot } from "@/runtime/plugin/render"
import { useLanguage } from "@/runtime/i18n/language"
import { useServer } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useTimelineController, type TimelineController, type TimelineSessionSource } from "./controller"
import type { TimelineFollow } from "./follow"
import { useFollowGestures } from "./scroll-follow"
import { useSelectedEffect } from "./selected-effect"
import { containsDirectory } from "@aicraft/util/path"
import { isWorkspaceDirectory } from "@/workspaces/paths"
import { useCommand } from "@/shell/commands/command"
import { usePluginScoped } from "@/runtime/plugin/commands"
import {
  SessionAncestorTrail,
  SessionHeaderLayout,
  SessionLocation,
  SessionTitleHeader,
} from "../session-identity-header"
import { SessionHeaderSpacer } from "@/session/header/session-header"
import { SessionHeaderGap } from "@/session/header/drag-area"
import { SessionWorkingIndicator } from "@/session/header/session-working-indicator"

type BlockingTask = {
  type: "shell" | "subagent"
  partID: string
  id?: string
  label?: string
}

type SessionBackground = {
  blocking: readonly BlockingTask[]
  tasks: readonly BackgroundTask[]
  move: () => Promise<void>
}

export function BackgroundMoveHint(props: { keybind?: string[]; onMove?: () => void }) {
  const language = useLanguage()
  const command = useCommand()
  const keys = () => props.keybind ?? command.keybindParts("session.background")
  const keybind = () => props.keybind?.join("+") ?? command.keybind("session.background")
  return (
    <Button
      data-component="session-background-hint"
      type="button"
      variant="ghost-faint"
      size="small"
      className="max-w-full"
      aria-label={language.t("session.background.moveInline", { keybind: keybind() })}
      onClick={() => props.onMove?.()}
    >
      <span className="min-w-0 truncate">{language.t("session.background.moveRunning")}</span>
      <Keybind keys={keys()} variant="neutral" />
    </Button>
  )
}

type MessageTimelineProps = {
  hideHeader?: boolean
  active?: boolean
  session: TimelineSessionSource
  view: MountedSession
  screen: SessionScreen
  background: SessionBackground
  actions?: SessionUserActions
  setScrollRef: (el: HTMLDivElement | undefined) => void
  follow: TimelineFollow
  onUserScroll: (target?: EventTarget | null) => void
  onHistoryScroll: () => void
  centered: boolean
  reserveReviewToggle: boolean
  onContentResize: () => void
  bottomInset?: number
  setVisibleRef?: (el: HTMLDivElement | undefined) => void
  anchor: (id: string) => string
  setRevealMessage?: (fn: (id: string, partID?: string) => void) => void
  setRevealPart?: (fn: (target: string) => boolean) => void
  setScrollToEnd?: (fn: (behavior?: ScrollBehavior) => void) => void
  setPage?: (fn: (direction: 1 | -1) => void) => void
  onResume?: (behavior?: ScrollBehavior) => void
  reveal?: {
    target: () => string | undefined
    done: () => void
  }
  search?: ReactElement
}

/**
 * The session's transcript.
 *
 * This is the scroll owner: it hands the viewport to the interaction hook, and the timeline inside only
 * renders rows. Jumping to a part, paging by a screen and landing at the end are DOM operations over that
 * viewport, installed once and read by the interaction hook through its refs.
 */
export function MessageTimeline(props: MessageTimelineProps) {
  const controller = useTimelineController({
    session: props.session,
    active: props.active !== false,
  })
  // The row the reader is following may still need its Markdown parsed. The candidate is computed during
  // render, hooks stay unconditional, and the effect starts and aborts the preload for one candidate at a time.
  const tail = props.follow.following() ? controller.data.projection.rows.at(-1) : undefined
  const preload = (() => {
    if (tail?._tag !== "AssistantPart" || tail.group.type !== "part") return
    const message = controller.data.projection.messageByID.get(tail.group.ref.messageID)
    if (message?.type !== "assistant" || message.time.completed === undefined) return
    const content = Timeline.resolveContent(message, tail.group.ref.partID)
    if (content?.type !== "text" || !content.text.trim()) return
    return { text: content.text, partID: tail.group.ref.partID }
  })()
  const preloadText = preload?.text
  const preloadPartID = preload?.partID
  // Start the required worker job while the rest of the selected view is constructed.
  useEffect(() => {
    if (!preloadText || !preloadPartID) return
    const controller = new AbortController()
    void preloadMarkdown(preloadText, preloadPartID, controller.signal).catch(() => undefined)
    return () => abort(controller)
  }, [preloadText, preloadPartID])
  return (
    <MessageTimelineView {...props} data={controller.data} action={controller.action} pending={controller.pending} />
  )
}

function MessageTimelineView(
  props: MessageTimelineProps & {
    data: TimelineController["data"]
    action: TimelineController["action"]
    pending: TimelineController["pending"]
  },
) {
  const language = useLanguage()
  const command = useCommand()
  const pluginScoped = usePluginScoped()
  const server = useServer()
  const data = server.ctx.data
  const sdk = useWorkspaceLocation()
  const sessionID = props.data.sessionID
  const titleLabel = props.data.titleLabel
  const parentID = props.data.parentID
  const parentTitle = props.data.parentTitle
  const childTitle = props.data.childTitle
  const projection = props.data.projection
  const viewport = useRef<HTMLDivElement | undefined>(undefined)

  // 会话目录要跟随路由与会话信息；冻结首渲染会用上别的会话（或空）的目录去解析项目。
  const sessionDirectory = props.session.data.info?.location.directory ?? sdk().directory
  // 项目表由同步陆续填充；固定依赖 sessionDirectory 会把首帧的空项目表钉住，头部工作区永远解析不出项目。
  const project = (() => {
    const session = props.session.data.info
    const projects = server.ctx.sync.data.project
    return session
      ? server.ctx.projects.forSession(session)
      : projects.find((item: { worktree: string }) => containsDirectory(item.worktree, sessionDirectory))
  })()
  const workspaceSession = useMemo(() => isWorkspaceDirectory(project, sessionDirectory), [project, sessionDirectory])
  // 项目表是异步同步进来的，依赖只写会话信息会让先到的空表永久生效。
  const headerProject = (() => {
    const session = props.session.data.info
    if (!session) return
    return server.ctx.projects.forSession(session)
  })()
  useSelectedEffect(project, props.active !== false, (selected) => {
    const directory = selected?.worktree
    if (!directory) return
    void data.location.vcs.sync({ directory }).catch(() => undefined)
  })

  const turnPadding = "px-4 md:px-6"
  const showHeader = useMemo(
    () => !props.hideHeader && (props.data.showHeader || workspaceSession),
    [props.hideHeader, props.data.showHeader, workspaceSession],
  )

  const [title, setTitle] = useState({
    draft: "",
    editing: false,
    menuOpen: false,
    pendingRename: false,
  })
  const titleRef = useRef<HTMLInputElement | null>(null)
  const setTitleInputRef = useCallback((element: HTMLInputElement | null) => {
    titleRef.current = element
  }, [])
  const sessionKey = props.data.sessionKey
  useEffect(() => {
    setTitle({ draft: "", editing: false, menuOpen: false, pendingRename: false })
  }, [sessionKey])

  const openTitleEditor = () => {
    if (sessionID === undefined || parentID) return
    setTitle((current) => ({ ...current, editing: true, draft: titleLabel ?? "" }))
    requestAnimationFrame(() => {
      const element = titleRef.current
      if (!element) return
      element.focus()
      element.select()
    })
  }
  const closeTitleEditor = () => {
    if (props.pending.rename) return
    setTitle((current) => ({ ...current, editing: false }))
  }
  const saveTitleEditor = async () => {
    if (!title.editing || props.pending.rename) return
    if (await props.action.rename(title.draft)) setTitle((current) => ({ ...current, editing: false }))
  }

  command.register(() =>
    props.active === false || props.hideHeader
      ? []
      : [
          {
            id: "session.rename",
            category: language.t("command.category.session") ?? "",
            title: language.t("command.session.rename") ?? "",
            keybind: "ctrl+r",
            disabled: sessionID === undefined || !!parentID || title.editing,
            skip: (event: KeyboardEvent) => pluginScoped(event.target),
            onSelect: openTitleEditor,
          },
          {
            id: "session.delete",
            category: language.t("command.category.session") ?? "",
            title: language.t("command.session.delete") ?? "",
            disabled: sessionID === undefined || !!parentID,
            onSelect: () => {
              if (sessionID !== undefined) props.action.showDelete(sessionID)
            },
          },
        ],
  )

  // 离开路由时收起正在编辑的标题；依赖写空只在首帧判断，切回别的会话后编辑框状态会残留。
  useEffect(() => {
    if (props.active !== false) return
    setTitle({ draft: "", editing: false, menuOpen: false, pendingRename: false })
  }, [props.active])

  // 后台任务与投影每次渲染都变，提示行必须跟着当前列表算。
  const backgroundHintPartID = (() => {
    const blocking = new Set(props.background.blocking.map((task: { partID: string }) => task.partID))
    if (blocking.size === 0) return
    return projection.rows
      .flatMap((row) =>
        Predicate.isTagged(row, "AssistantPart") ? (row.group.type === "part" ? [row.group.ref] : row.group.refs) : [],
      )
      .findLast((ref) => blocking.has(ref.partID))?.partID
  })()

  const sessionDocument = useMemo(
    () => ({
      sessionID: sessionID ?? "",
      messages: props.data.messages,
      status: props.session.data.status,
      diffs: [],
    }),
    [sessionID, props.data.messages, props.session.data.status],
  )

  // The viewport operations the interaction hook calls back into. They read the live element, never a snapshot.
  const scrollToEndNow = useCallback((behavior?: ScrollBehavior) => {
    const element = viewport.current
    if (!element) return
    element.scrollTo({ top: element.scrollHeight, behavior })
  }, [])
  const pageNow = useCallback((direction: 1 | -1) => {
    const element = viewport.current
    if (!element) return
    element.scrollBy({ top: direction * element.clientHeight * 0.9, behavior: "auto" })
  }, [])
  // A tool call renders as a row part; the shell's background pointer reports the shell id's part.
  const revealPartNow = useCallback((target: string) => {
    const hit = viewport.current?.querySelector<HTMLElement>(`[data-timeline-part-id="${target}"]`)
    if (!hit) return false
    hit.scrollIntoView({ block: "start", behavior: "auto" })
    return true
  }, [])
  const revealMessageNow = useCallback(
    (id: string, partID?: string) => {
      const element = viewport.current
      if (!element) return
      if (partID) {
        revealPartNow(partID)
        return
      }
      element.querySelector<HTMLElement>(`[data-message-id="${id}"]`)?.scrollIntoView({ block: "start", behavior: "auto" })
    },
    [revealPartNow],
  )

  useEffect(() => {
    props.setScrollToEnd?.(scrollToEndNow)
    props.setPage?.(pageNow)
    props.setRevealMessage?.(revealMessageNow)
    props.setRevealPart?.(revealPartNow)
  }, [
    props.setScrollToEnd,
    props.setPage,
    props.setRevealMessage,
    props.setRevealPart,
    scrollToEndNow,
    pageNow,
    revealMessageNow,
    revealPartNow,
  ])

  // The reader's own input drives follow; growth only pins the view while it is following.
  const gestures = useFollowGestures(props.follow)
  const [content, setContent] = useState<HTMLDivElement | undefined>(undefined)
  // A ref detach is not a state change: writing `undefined` there setState during the commit that removed the
  // node, and the duplicate-keyed rows above turned that write into its own re-render.
  const attachContent = useCallback((element: HTMLDivElement | null) => {
    if (element) setContent(element)
  }, [])
  useResizeObserver(
    () => [content],
    () => {
      const element = viewport.current
      if (!element || !props.follow.following()) return
      element.scrollTop = element.scrollHeight
    },
  )

  // A session switch starts at its newest content; a reader who left follow keeps their own place within one session.
  useEffect(() => {
    const element = viewport.current
    if (!element || !props.follow.following()) return
    element.scrollTop = element.scrollHeight
  }, [props.data.sessionID])

  // The route opened this session on one tool call; land on it once per history entry.
  useEffect(() => {
    const target = props.reveal?.target()
    if (!target) return
    const element = viewport.current
    if (!element) return
    const found = element.querySelector<HTMLElement>(`[data-timeline-part-id="${target}"]`)
    if (!found) return
    found.scrollIntoView({ block: "start", behavior: "auto" })
    props.reveal?.done()
  })

  const activity = (
    <div
      className={clsx({
        "min-w-0 w-full max-w-full": true,
        "md:max-w-session md:mx-auto": props.centered,
      })}
    >
      <div
        className={`flex min-h-9 items-start gap-3 pb-1 pt-3 text-[15px] font-[530] leading-text-compact ${turnPadding}`}
      >
        {backgroundHintPartID && (
          <div data-component="session-background-hint-row">
            <BackgroundMoveHint onMove={props.background.move} />
          </div>
        )}
      </div>
    </div>
  )

  const header = (
    <SessionTitleHeader>
      <SessionHeaderLayout
        title={title.editing ? title.draft : childTitle}
        location={
          <>
            <SessionLocation
              project={headerProject}
              directory={sessionDirectory}
              compact={!!parentID}
              trailing={!!(parentID || childTitle || title.editing)}
              context={{
                get session() {
                  return props.view
                },
                get screen() {
                  return props.screen
                },
              }}
            />
            {parentID && (
              <SessionAncestorTrail
                sessionID={sessionID ?? ""}
                parentID={parentID}
                parentTitle={parentTitle}
                trailing={!!(childTitle || title.editing)}
              />
            )}
          </>
        }
        actions={(fit) =>
          sessionID ? (
            <>
              {props.search}
              <PluginSlot
                at="session.header"
                input={{
                  get session() {
                    return props.view
                  },
                  get screen() {
                    return props.screen
                  },
                  get active() {
                    return props.active !== false
                  },
                  get compact() {
                    return fit.compact
                  },
                }}
              />
              <SessionHeaderSpacer visible={props.reserveReviewToggle} />
            </>
          ) : undefined
        }
      >
        {parentID && childTitle && (
          <>
            <SessionWorkingIndicator sessionID={sessionID} />
            <h1
              data-slot="session-title-child"
              dir="auto"
              className="max-w-[45%] shrink-0 w-fit truncate rounded-[6px] px-1 py-1.5 text-[13.5px] font-semibold leading-[18px] tracking-[-0.02em] text-v2-text-text-base"
            >
              {childTitle}
            </h1>
          </>
        )}
        {!parentID &&
          (childTitle || title.editing) &&
          (title.editing ? (
            <InlineInput
              ref={setTitleInputRef}
              data-slot="session-title-child"
              dir="auto"
              value={title.draft}
              disabled={props.pending.rename}
              className={clsx(
                "block text-[13.5px] font-semibold leading-[18px] tracking-[-0.02em] text-v2-text-text-base field-sizing-content rounded-[6px] px-1 py-1.5",
                { "max-w-[45%] shrink-0": !!parentID },
              )}
              style={{ textAlign: "start" }}
              onInput={(event) => setTitle((current) => ({ ...current, draft: event.currentTarget.value }))}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (event.nativeEvent.isComposing || event.keyCode === 229) return
                if (event.key === "Enter") {
                  event.preventDefault()
                  void saveTitleEditor()
                  return
                }
                if (event.key === "Escape") {
                  event.preventDefault()
                  closeTitleEditor()
                }
              }}
              onBlur={() => void saveTitleEditor()}
            />
          ) : (
            <h1
              data-slot="session-title-child"
              className={clsx(
                "truncate text-[13.5px] font-semibold leading-[18px] tracking-[-0.02em] text-v2-text-text-base w-fit rounded-[6px] px-1 py-1.5 hover:bg-v2-overlay-simple-overlay-hover",
                { "max-w-[45%] shrink-0": !!parentID },
              )}
              onClick={openTitleEditor}
            >
              {childTitle}
            </h1>
          ))}
        {!parentID && sessionID && (
          <Menu
            gutter={6}
            placement="bottom-start"
            open={title.menuOpen}
            onOpenChange={(open) => setTitle((current) => ({ ...current, menuOpen: open }))}
          >
            <Menu.Trigger
              as={IconButton}
              icon={<Icon name="outline-dots" />}
              variant="ghost-muted"
              size="large"
              className="shrink-0"
              aria-label={language.t("common.moreOptions")}
              aria-expanded={title.menuOpen}
            />
            {createPortal(
              <Menu.Content
                className="session-options-menu w-max"
                style={{ minWidth: "0" }}
                onCloseAutoFocus={(event) => {
                  if (!title.pendingRename) return
                  event.preventDefault()
                  setTitle((current) => ({ ...current, pendingRename: false }))
                  openTitleEditor()
                }}
              >
                <Menu.Item
                  onSelect={() => {
                    setTitle((current) => ({ ...current, pendingRename: true, menuOpen: false }))
                  }}
                >
                  {language.t("common.rename")}
                </Menu.Item>
                <Menu.Item onSelect={() => sessionID && void props.action.export(sessionID)}>
                  {language.t("common.export")}…
                </Menu.Item>
                <Menu.Separator />
                <Menu.Item onSelect={() => sessionID && props.action.showDelete(sessionID)}>
                  {language.t("common.delete")}…
                </Menu.Item>
              </Menu.Content>,
              document.body,
            )}
          </Menu>
        )}
        {!title.editing && <SessionHeaderGap />}
      </SessionHeaderLayout>
    </SessionTitleHeader>
  )

  // The scrollbar thumb draws in an external track, which excludes the composer's inset.
  const [thumbContainer, setThumbContainer] = useState<HTMLDivElement | undefined>(undefined)
  const attachThumb = useCallback((element: HTMLDivElement | null) => {
    if (element) setThumbContainer(element)
  }, [])
  const timelineStyle = useMemo(
    () =>
      ({
        // The dark replica sets `session-panel` transparent, so the timeline paints its own canvas from the shell's
        // variable; a literal grey turned the whole column black under the light scheme.
        background: "var(--color-main, var(--v2-background-bg-base))",
        // Sticky accordions inside clear the session header while it is shown.
        "--sticky-accordion-top": showHeader ? "var(--session-header-height, 48px)" : "0px",
      }) as CSSProperties,
    [showHeader],
  )
  const bottomInset = props.bottomInset ?? 0

  return (
    <div data-slot="answer-timeline" className="relative h-full w-full min-w-0" style={timelineStyle}>
      <ScrollView
        data-slot="session-timeline-scroll"
        viewportRef={(element) => {
          viewport.current = element
          props.setScrollRef(element)
          props.setVisibleRef?.(element)
        }}
        thumbContainer={thumbContainer}
        onScroll={(event) => {
          gestures.onScroll(event.currentTarget)
          props.onUserScroll(event.currentTarget)
          props.onHistoryScroll()
        }}
        onWheel={(event) => gestures.onWheel(event.currentTarget, event.deltaY)}
        onPointerDown={() => gestures.onPointerDown()}
        onPointerUp={() => gestures.onPointerUp()}
        onPointerCancel={() => gestures.onPointerUp()}
        onTouchStart={(event) => gestures.onTouchStart(event.currentTarget, event.target, event.touches[0]?.clientY ?? 0)}
        onTouchMove={(event) => gestures.onTouchMove(event.currentTarget, event.touches[0]?.clientY ?? 0)}
        onTouchEnd={() => gestures.onTouchEnd()}
        onTouchCancel={() => gestures.onTouchEnd()}
        className="relative h-full w-full min-w-0"
        style={timelineStyle}
      >
        {showHeader ? header : <div aria-hidden="true" className="h-4 md:hidden" />}
        <div ref={attachContent}>
          <SessionTimeline
            document={sessionDocument}
            actions={props.actions}
            reasoningMode={props.data.reasoningMode()}
            shellToolDefaultOpen={props.data.shellToolPartsExpanded()}
            editToolDefaultOpen={props.data.editToolPartsExpanded()}
            timelineDetail={props.data.timelineDetail}
            anchor={props.anchor}
            revealPart={revealPartNow}
            centered={props.centered}
          />
        </div>
        <div data-timeline-row="bottom-spacer" className="w-full">
          {activity}
        </div>
        <div aria-hidden="true" data-timeline-inset className="shrink-0" style={{ height: `${bottomInset}px` }} />
      </ScrollView>
      <div
        ref={attachThumb}
        data-slot="session-timeline-visible"
        className="pointer-events-none absolute inset-x-0 top-0"
        style={{ bottom: `${bottomInset}px` }}
      />
      {!props.follow.following() && (
        <button
          type="button"
          data-slot="answer-to-bottom"
          aria-label={language.t("session.messages.jumpToLatest")}
          className="absolute left-1/2 z-[8] flex size-7 -translate-x-1/2 items-center justify-center rounded-full transition-opacity hover:opacity-90 active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-v2-border-border-focus"
          style={{
            bottom: `${bottomInset + 16}px`,
            backgroundColor: "var(--v2-background-bg-base)",
            color: "var(--v2-text-text-base)",
            boxShadow: "var(--v2-elevation-raised)",
          }}
          onClick={() => props.onResume?.()}
        >
          <Icon aria-hidden="true" name="arrow-down" size="small" />
        </button>
      )}
    </div>
  )
}
