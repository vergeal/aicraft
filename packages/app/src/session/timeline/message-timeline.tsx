/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { useEffect, useMemo, useState, type ReactElement } from "react"
import { Predicate } from "effect"
import { abort } from "@aicraft/util/abort"
import { createAnimatedPresence } from "@/runtime/animated-presence"
import type { SessionUserActions } from "@aicraft/session-ui/actions"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Menu } from "@aicraft/ui/menu"
import { InlineInput } from "@aicraft/ui/inline-input"
import { Keybind } from "@aicraft/ui/keybind"
import type { BackgroundTask, MountedSession, SessionScreen } from "@aicraft/aix/gui"
import { PluginSlot } from "@/runtime/plugin/render"
import { useLanguage } from "@/runtime/i18n/language"
import { useServer } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import { Timeline } from "@aicraft/session-ui/timeline/projection"
import { preloadMarkdown } from "@aicraft/session-ui/markdown-cache"
import { useTimelineController, type TimelineController, type TimelineSessionSource } from "./controller"
import type { TimelineFollow } from "./follow"
import { AnswerTimeline } from "./answer-timeline"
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
      aria-label={language.t("session.background.moveInline", {
        keybind: keybind(),
      })}
      onClick={() => props.onMove?.()}
    >
      <span className="min-w-0 truncate">{language.t("session.background.moveRunning")}</span>
      <Keybind keys={keys()} variant="neutral" />
    </Button>
  )
}
type MessageTimelineProps = {
  hideHeader?: boolean
  /** Hands the header's empty gap to the pane's window drag area. */
  registerHeaderGap?: (gap: HTMLElement) => () => void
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
  reveal?: {
    target: () => string | undefined
    done: () => void
  }
  search?: ReactElement
}
export function MessageTimeline(props: MessageTimelineProps) {
  const controller = useTimelineController({
    session: props.session,
    active: props.active !== false,
  })
  const tail = props.follow.following() ? controller.data.projection.rows.at(-1) : undefined
  if (tail?._tag === "AssistantPart" && tail.group.type === "part") {
    const message = controller.data.projection.messageByID.get(tail.group.ref.messageID)
    if (message?.type === "assistant" && message.time.completed !== undefined) {
      const content = Timeline.resolveContent(message, tail.group.ref.partID)

      // Start the required worker job while the rest of the selected view is constructed.
      if (content?.type === "text" && content.text.trim()) {
        const preload = new AbortController()
        useEffect(() => {
          return () => abort(preload)
        }, [])
        void preloadMarkdown(content.text, tail.group.ref.partID, preload.signal).catch(() => undefined)
      }
    }
  }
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
  useSelectedEffect(project, props.active !== false, (project) => {
    const directory = project?.worktree
    if (!directory) return
    void data.location.vcs
      .sync({
        directory,
      })
      .catch(() => undefined)
  })
  const turnPadding = () => "px-4 md:px-6"
  const showHeader = useMemo(
    () => !props.hideHeader && (props.data.showHeader || workspaceSession),
    [workspaceSession],
  )
  const [title, setTitle] = useState({
    draft: "",
    editing: false,
    menuOpen: false,
    pendingRename: false,
  })
  let titleRef: HTMLInputElement | undefined
  const sessionKey = props.data.sessionKey
  useEffect(() => {
    setTitle({
      draft: "",
      editing: false,
      menuOpen: false,
      pendingRename: false,
    })
  }, [sessionKey])
  const openTitleEditor = () => {
    if (sessionID === undefined || parentID) return
    setTitle((current) => ({
      ...current,
      editing: true,
      draft: titleLabel ?? "",
    }))
    requestAnimationFrame(() => {
      if (!titleRef) return
      titleRef.focus()
      titleRef.select()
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
    setTitle({
      draft: "",
      editing: false,
      menuOpen: false,
      pendingRename: false,
    })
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
  const [backgroundHintRef, setBackgroundHintRef] = useState<HTMLDivElement | null>(null)
  // `createAnimatedPresence` still takes readers (runtime lane); the values below are resolved with those readers.
  const backgroundHintPresence = createAnimatedPresence(backgroundHintPartID, backgroundHintRef, sessionID, 1000)

  // The bottom lane keeps the background hint in place without competing with the task-level Working header.
  const activity = () => (
    <div
      className={clsx({
        "min-w-0 w-full max-w-full": true,
        "md:max-w-session md:mx-auto": props.centered,
      })}
    >
      <div
        className={`flex min-h-9 items-start gap-3 pb-1 pt-3 text-[15px] font-[530] leading-text-compact ${turnPadding()}`}
      >
        {backgroundHintPresence.present() && (
          <div
            ref={setBackgroundHintRef}
            data-component="session-background-hint-row"
            className={clsx("duration-150 motion-reduce:animate-none", {
              "animate-in fade-in": backgroundHintPresence.animate() && backgroundHintPresence.show(),
              "animate-out fade-out fill-mode-forwards":
                backgroundHintPresence.animate() && !backgroundHintPresence.show(),
            })}
          >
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
              {parentID && childTitle}
            </h1>
          </>
        )}
        {!parentID &&
          (childTitle || title.editing) &&
          (title.editing ? (
            <InlineInput
              ref={(el) => {
                titleRef = el ?? undefined
              }}
              data-slot="session-title-child"
              dir="auto"
              value={title.draft}
              disabled={props.pending.rename}
              className={clsx("block text-[13.5px] font-semibold leading-[18px] tracking-[-0.02em] text-v2-text-text-base field-sizing-content rounded-[6px] px-1 py-1.5", {
                "max-w-[45%] shrink-0": !!parentID,
              })}
              style={{
                textAlign: "start",
              }}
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
              className={clsx("truncate text-[13.5px] font-semibold leading-[18px] tracking-[-0.02em] text-v2-text-text-base w-fit rounded-[6px] px-1 py-1.5 hover:bg-v2-overlay-simple-overlay-hover", {
                "max-w-[45%] shrink-0": !!parentID,
              })}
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
                style={{
                  minWidth: "0",
                }}
                onCloseAutoFocus={(event) => {
                  if (!title.pendingRename) return
                  event.preventDefault()
                  setTitle((current) => ({ ...current, pendingRename: false }))
                  openTitleEditor()
                }}
              >
                <Menu.Item
                  onSelect={() => {
                    setTitle((current) => ({ ...current, pendingRename: true }))
                    setTitle((current) => ({ ...current, menuOpen: false }))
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
        {!title.editing && <SessionHeaderGap active={props.active !== false} register={props.registerHeaderGap} />}
      </SessionHeaderLayout>
    </SessionTitleHeader>
  )
  return (
    <AnswerTimeline
      header={header}
      showHeader={showHeader}
      activity={activity()}
      messages={props.data.messages}
      pendingInputIDs={props.data.pendingInputIDs}
      sessionID={sessionID}
      actions={props.actions}
      view={props.data.transcriptView}
      collapseTiming={props.data.collapseTiming}
      foldedReplies={props.data.foldedReplies}
      bottomInset={props.bottomInset ?? 0}
      positionKey={props.data.sessionKey}
      active={props.active !== false}
      follow={props.follow}
      setScrollRef={props.setScrollRef}
      setVisibleRef={props.setVisibleRef}
      onUserScroll={props.onUserScroll}
      onHistoryScroll={props.onHistoryScroll}
      onContentResize={props.onContentResize}
      onRestore={() =>
        props.follow.dispatch({
          type: "detach",
        })
      }
      onRestoreMiss={() =>
        props.follow.dispatch({
          type: "follow",
        })
      }
      setRevealMessage={props.setRevealMessage}
      setRevealPart={props.setRevealPart}
      setScrollToEnd={props.setScrollToEnd}
      setPage={props.setPage}
    />
  )
}
