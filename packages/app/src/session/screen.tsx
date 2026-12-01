/** @jsxImportSource react */
import { clsx } from "clsx"
import { useCallback, useEffect, useRef, useState } from "react"
import { ErrorBoundary } from "@aicraft/ui/react"
import { ResizeHandle } from "@aicraft/ui/resize-handle"
import type { BackgroundTask, MountedSession, SessionScreen } from "@aicraft/aix/gui"
import { MessageTimeline } from "@/session/timeline/message-timeline"
import { ComposerDropzone } from "@/composer/dropzone"
import { useSettings } from "@/settings/model"
import type { SessionModel } from "@/session/model"
import { SessionErrorFallback } from "@/session/route-error"
import { SESSION_PANEL_WIDTH_MIN } from "@/session/session-panel-width"
import { useLayout } from "@/shell/state/layout"
import { SessionPanelFrame } from "@/session/session-frame"
import { PluginLinks } from "@/runtime/plugin/render"
import { createPanelSidebar, createRegion, MobilePanel } from "@/runtime/plugin/panels"
import { createMobileViews, MobileViewTabs } from "@/runtime/plugin/mobile"
import { usePluginAttachment } from "@/runtime/plugin/host-apis"
import { createMountedSession } from "@/runtime/plugin/mounted-session"
import { useUsageExceededDialogs } from "./usage-exceeded-dialogs"

import { useSessionScreenLayout } from "./screen-layout"
import { PaneTabs, SideRegion } from "@/runtime/plugin/side-region"
import { createPaneDrag } from "@/runtime/plugin/pane-drag"
import { useLanguage } from "@/runtime/i18n/language"
import { IconButton } from "@aicraft/ui/icon-button"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { Tooltip } from "@aicraft/ui/tooltip"
import { useSessionTimelineInteraction } from "./timeline/interaction"
import { createTimelineSearchController } from "./timeline/search-controller"
import { TimelineSearchBar } from "./timeline/search-bar"
import { createTimelineQuote, TimelineQuote } from "./timeline/quote"
import { createTimelineQuoteHighlight } from "./timeline/quote-highlight"
import { ActiveSessionComposerRegion, createActiveSessionRegion } from "./composer/region"
import { SessionLocation } from "./session-identity-header"
import { SessionHeaderDrag, windowDragEnabled } from "./header/drag-area"
import { usePlatform } from "@/runtime/platform/platform"
import { useServer } from "@/runtime/server/current"
import { useTimelineCache } from "./timeline/cache"
import { useSelectedSessionKey } from "./route-view-cache"
import { createPanelMotion, holdLandingWidth, panelOpacity, setPanelResizing } from "@/shell/panel-motion"
export function SessionScreenView(props: { session: SessionModel }) {
  // Link handling for the rest of the screen; each cached timeline provides its own for its session.
  const mounted = createMountedSession(props.session)
  return (
    <PluginLinks session={mounted.view}>
      <SessionScreenContent
        session={props.session}
        screen={mounted.screen}
        view={mounted.view}
        bindBackground={mounted.bindBackground}
        bindPrompt={mounted.bindPrompt}
      />
    </PluginLinks>
  )
}
function SessionScreenContent(props: {
  session: SessionModel
  /** One object per routed session; renders receive each through a reactive prop instead of remounting. */
  view: MountedSession
  screen: SessionScreen
  bindBackground: (tasks: readonly BackgroundTask[]) => void
  bindPrompt: (prompt: { quotable: boolean; focus: () => void; focused: () => boolean }) => void
}) {
  const session = props.session
  const language = useLanguage()
  const attachment = usePluginAttachment()
  const settings = useSettings()
  const server = useServer()
  const isDesktop = session.isDesktop
  const bottomMobileTabs = settings.general.mobileTitlebarPosition === "bottom"
  const sidebar = createPanelSidebar()
  const region = createRegion({
    region: "side",
    // The region still reads its inputs through accessors; this view is a plain value.
    view: props.view,
    screen: props.screen,
    tabs: session.layout.tabs,
    closed: attachment.closed,
    open: (key) => attachment.openTab(key, props.view),
    side: session.layout.view.side,
    // Closing the last tab closes the side region, which opens with a new tab next time. The user's own hand closed
    // it, so it goes at once.
    onEmptied: () => {
      if (!session.layout.view.side.opened()) return
      session.layout.view.side.toggle()
      sideMotion.sync(false)
    },
    settled: (run) => sideMotion.whenSettled(run),
  })
  useEffect(() => {
    return attachment.region(region)
  }, [])
  const mobile = createMobileViews()
  // Read every render: the bottom pane gains tabs as the session opens them.
  const bottomTabs = region.pane("bottom").keys.length > 0
  // 底部面板的开关是独立状态；只依赖 bottomTabs 会让开关切换后拖拽的落点仍按旧值判断。
  const bottomOpen = bottomTabs && session.layout.view.bottom.opened()
  const drag = createPaneDrag({
    identity: session.layout.tabKey,
    shown: (pane) => (pane === "bottom" ? bottomOpen : region.pane(pane).keys.length > 0),
    drop: (key, target) =>
      (() => {
        session.layout.tabs.move(key, target.pane, target.before)
        if (target.pane === "bottom") session.layout.view.bottom.setOpened(true)
      })(),
  })
  const screen = useSessionScreenLayout(session, {
    wide: region.wide,
    panel: region.pane("side").selected,
    widths: useLayout().panelWidth,
  })
  const timeline = useSessionTimelineInteraction(session)
  // `screen.panel.ref` is a state setter, and React detaches a callback ref whose identity changed since the last
  // render by calling it with null. An inline callback therefore wrote `undefined` on every render and re-rendered
  // this screen without end. One stable callback, reading the setter through a ref, ends the loop.
  const panelRowRef = useRef(screen.panel.ref)
  panelRowRef.current = screen.panel.ref
  const attachPanelRow = useCallback((element: HTMLDivElement | null) => {
    // Detaching is not a layout change: writing `undefined` here only re-rendered the screen that is being removed.
    if (element) panelRowRef.current(element)
  }, [])
  const timelineSearch = createTimelineSearchController({
    sessionID: session.identity.sessionID,
    scrollRef: timeline.scroller,
    revealMessage: timeline.actions.revealMessage,
    pauseAutoScroll: () =>
      timeline.follow.dispatch({
        type: "detach",
      }),
  })
  const messagesReady = timeline.ready
  const [store, setStore] = useState<{
    timelineScrollbarHidden: boolean
    sideMounted: boolean
    mobileCached: string[]
  }>({
    timelineScrollbarHidden: false,
    sideMounted: false,
    mobileCached: [],
  })
  // A field write names its key, as the store setter did.
  const update = <K extends keyof typeof store>(key: K, value: (typeof store)[K] | ((current: (typeof store)[K]) => (typeof store)[K])) =>
    setStore((current) => ({
      ...current,
      [key]: typeof value === "function" ? (value as (current: (typeof store)[K]) => (typeof store)[K])(current[key]) : value,
    }))
  const sideVisible = isDesktop && screen.side.open

  // A panel that reads as its own screen takes the whole content area instead of sharing the row with the
  // conversation: the chat beside it is hidden and the region drops its card edge.
  // 侧栏选中面板会换，冻结在 sideVisible 上会让「整屏面板」判断停在首帧。
  const fullSide = sideVisible && !!region.pane("side").selected?.provider.full
  const sessionInfo = session.data.info
  const location = {
    directory: () => sessionInfo?.location.directory,
    // 项目表随同步填充，forSession 每次渲染重算，否则先到的空表会永久生效。
    project: sessionInfo ? server.ctx.projects.forSession(sessionInfo) : undefined,
  }

  // The chat keeps its open width as the far end of a close's travel: the last width it had while the side was open.
  const openWidth = useRef<string | undefined>(undefined)
  if (sideVisible) openWidth.current = screen.panel.width
  const chatOpenWidth = openWidth.current
  const chat = useRef<HTMLDivElement | undefined>(undefined);const sidePresence = useRef<HTMLDivElement | undefined>(undefined);// Once opened, the side region stays mounted and is skipped by content-visibility when a close settles, so neither
  // direction mounts its contents mid-flight, and a reopen reuses their style and layout.
  const sideContent = useRef<HTMLDivElement | undefined>(undefined);// While the left sidebar moves the side panel's edge, its contents keep the width they land at, and centred content,
  // like a Markdown preview, keeps its place rather than jumping by half the change. The side region's content box is
  // the one element whose own width reads the hold.
  holdLandingWidth(
    () => sideContent.current,
    "blocks",
    () => sideContent.current?.querySelector<HTMLElement>('[data-slot="session-review-content"]'),
  )
  const sideMotion = createPanelMotion({
    open: sideVisible,
    identity: session.layout.tabKey,
    // The chat's real width moves the side panel's edge, whose contents keep their open width pinned to it.
    paint: (closed) => {
      // Dims the contents as they leave and fades them in as they arrive.
      if (sideContent.current) sideContent.current.style.opacity = panelOpacity(closed)
      if (!chat.current) return
      const open = chatOpenWidth ?? "100%"
      if (closed === 1) {
        chat.current.style.width = "100%"
        return
      }
      chat.current.style.width = closed === 0 ? open : `calc(${open} + (100% - ${open}) * ${closed})`
    },
    element: sidePresence.current,
    distance: screen.side.width,
  })
  const revealTimelineScrollbar = (event: { target: EventTarget | null }) => {
    if (!store.timelineScrollbarHidden) return
    if (!(event.target instanceof Element) || !event.target.closest('[data-slot="session-timeline-scroll"]')) return
    update("timelineScrollbarHidden", false)
  }
  // 侧栏一旦打开过就保持挂载；依赖写空只在首帧判断，之后打开侧栏不会标记，内容每次重建。
  useEffect(() => {
    if (screen.side.open) update("sideMounted", true)
  }, [screen.side.open])
  const mobileView = attachment.mobile.current
  const mobileEntry = mobileView === "session" ? undefined : mobile.find(mobileView)
  const conversationVisible = isDesktop || mobileView === "session"

  // Narrow-screen views that ask to stay mounted once shown, e.g. a terminal that keeps its shell's screen.
  useEffect(() => {
    const entry = mobileEntry
    if (isDesktop || !entry?.mobile.cached || store.mobileCached.includes(entry.key)) return
    update("mobileCached", (keys) => [...keys, entry.key])
  }, [mobileEntry])
  const cachedViews = store.mobileCached.flatMap((key) => mobile.find(key) ?? [])
  const composer = createActiveSessionRegion({
    session,
    screen,
    timeline,
    region,
    visible: conversationVisible,
  })
  props.bindBackground(composer.requests.background.tasks)
  props.bindPrompt({
    quotable: composer.quote.available(),
    focus: composer.quote.focus,
    focused: composer.focused,
  })
  useUsageExceededDialogs({
    selection: () => composer.active?.composer.model.selection,
    onDone: () => composer.active?.composer.restoreFocus(),
  })
  const quote = createTimelineQuote({
    root: timeline.scroller,
    sessionKey: session.identity.sessionKey,
    enabled: () => conversationVisible && composer.quote.available(),
    add: composer.quote.add,
  })
  createTimelineQuoteHighlight({
    root: timeline.scroller,
    source: composer.quote.source,
    enabled: () => conversationVisible && composer.quote.available(),
  })
  const platform = usePlatform()
  const headerGap = useRef<HTMLElement | undefined>(undefined)
  const registerHeaderGap = (gap: HTMLElement) => {
    headerGap.current = gap
    return () => {
      if (headerGap.current === gap) headerGap.current = undefined
    }
  }
  const selectedSessionKey = useSelectedSessionKey()
  const cachedView = useRef<MountedSession | undefined>(undefined)
  const timelineView = useTimelineCache(
    session,
    (source, active) => {
      // A cached timeline keeps its own session's latest object while another session is routed: the reader holds the
      // last view that belonged to this source, and only a selected timeline writes a new one.
      const own = active ? (props.view.id === source.identity.sessionID ? props.view : cachedView.current) : cachedView.current
      if (active && props.view.id === source.identity.sessionID) cachedView.current = own
      // A cached timeline whose session has never been routed has no view to render against yet.
      if (!own) return null
      const actions = composer.actions.timeline({
        sessionID: source.identity.sessionID,
        isChild: source.data.info?.subagent === true,
      })
      return (
        <PluginLinks session={own} active={active}>
          <MessageTimeline
            active={active}
            hideHeader={!isDesktop}
            registerHeaderGap={registerHeaderGap}
            session={source}
            view={own}
            screen={props.screen}
            background={composer.requests.background}
            actions={actions}
            setScrollRef={timeline.view.setScrollRef}
            follow={timeline.follow}
            onUserScroll={timeline.view.markUserScroll}
            onHistoryScroll={timeline.view.onHistoryScroll}
            centered={screen.centered}
            reserveReviewToggle={!sideVisible}
            onContentResize={timeline.view.contentResized}
            bottomInset={timeline.inset()}
            setVisibleRef={timeline.view.setVisibleRef}
            anchor={timeline.view.anchor}
            setRevealMessage={timeline.view.setRevealMessage}
            setRevealPart={timeline.view.setRevealPart}
            reveal={timeline.view.reveal}
            setScrollToEnd={timeline.view.setScrollToEnd}
            setPage={timeline.view.setPage}
            search={active ? <TimelineSearchBar controller={timelineSearch} /> : undefined}
          />
        </PluginLinks>
      )
    },
    // The route view cache swaps the selected session through this signal: a view that is mounted again has
    // to know it stopped being the one on screen, or its landing never re-arms after the DOM moves back in.
    conversationVisible && messagesReady && selectedSessionKey === session.identity.sessionKey,
    (sessionID) => server.ctx.data.session.message.list(sessionID),
  )
  const mobileTabs = () =>
    session.identity.sessionKey && (
      <MobileViewTabs
        bottom={bottomMobileTabs}
        screen={props.screen}
        views={mobile}
        region={region}
        current={mobileView}
        session={props.view}
        sidebar={sidebar}
        onSelect={attachment.mobile.select}
      />
    )
  const sessionPanelContent = () => (
    <>
      <ComposerDropzone
        active={composer.drop.active()}
        input={composer.drop.input()}
        identity={session.layout.tabKey}
      />
      <TimelineQuote controller={quote} />
      {!isDesktop && !!session.identity.params.id && !bottomMobileTabs && mobileTabs()}
      {/* Narrow screens hide the timeline header, so the session's location gets its own bar. */}
      {!isDesktop && !!session.identity.params.id && mobileView === "session" && (
        <div
          data-slot="session-location-bar"
          className="flex h-9 shrink-0 items-center border-b border-v2-border-border-base px-2"
        >
          <SessionLocation
            project={location.project}
            directory={location.directory()}
            compact={!!session.data.info?.parentID}
            context={{
              get session() {
                return props.view
              },
              screen: props.screen,
            }}
          />
        </div>
      )}
      {/* Surface query errors without suspending session metadata while messages load. */}
      {timeline.resource.error &&
        (() => {
          throw timeline.resource.error
        })()}
      <div className="relative isolate flex-1 min-h-0 overflow-hidden">
        {!isDesktop &&
          session.identity.params.id &&
          cachedViews.map((entry) => (
            <div
              className={clsx("absolute inset-0", {
                invisible: mobileView !== entry.key,
              })}
              inert={mobileView !== entry.key || undefined}
            >
              <MobilePanel
                screen={props.screen}
                entry={entry}
                view={props.view}
                sidebar={sidebar}
                visible={mobileView === entry.key}
                open={() => region.openFor(entry.plugin)}
              />
            </div>
          ))}
        {!isDesktop && mobileEntry?.mobile.cached ? (
          <></>
        ) : !isDesktop && session.identity.params.id && mobileEntry ? (
          <MobilePanel
            screen={props.screen}
            entry={mobileEntry}
            view={props.view}
            sidebar={sidebar}
            visible
            open={() => region.openFor(mobileEntry.plugin)}
          />
        ) : session.identity.params.id ? (
          messagesReady ? (
            timelineView
          ) : (
            <SessionHistoryLoading />
          )
        ) : null}
      </div>

      {/* The composer region overflows this zero-height row upward, over a timeline that scrolls on underneath it. It
          stays shallower than the timeline's observed elements, so their resizes from its inset arrive in the same
          ResizeObserver pass. */}
      <div className="relative z-[70] flex h-0 shrink-0 flex-col justify-end">
        {composer.active && (
          <ActiveSessionComposerRegion
            session={session}
            view={props.view}
            screen={props.screen}
            model={composer.active}
            suggestionBoundary={timeline.visible}
            onReveal={timeline.actions.revealPart}
          />
        )}
      </div>
      {!isDesktop && !!session.identity.params.id && bottomMobileTabs && mobileTabs()}
    </>
  )
  return (
    <>
      <div
        className={clsx("flex-1 min-h-0 flex flex-col gap-2 ps-0 pe-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]", {
          "gap-0 pe-0 pb-0 pt-0": fullSide,
        })}
      >
        <div
          ref={attachPanelRow}
          data-pane-row
          className={clsx("relative flex-1 min-h-0 flex flex-col md:flex-row gap-2", {
            "gap-0": fullSide,
          })}
        >
          <div
            ref={(el) => {
              // The timeline's scrollbar reveal listens on wheel, which React cannot register passively; a
              // non-passive listener would make the timeline's own scroll wait on it.
              chat.current?.removeEventListener("wheel", revealTimelineScrollbar)
              chat.current = el ?? undefined
              chat.current?.addEventListener("wheel", revealTimelineScrollbar, {
                passive: true,
              })
            }}
            className={clsx("relative z-10 min-w-0 shrink-0 flex flex-col min-h-0 h-full flex-1 md:flex-none", {
              hidden: fullSide,
            })}
            data-slot="session-chat-panel"
            data-scrollbar-hidden={store.timelineScrollbarHidden}
            onPointerMove={revealTimelineScrollbar}
            onPointerDown={revealTimelineScrollbar}
            onKeyDown={revealTimelineScrollbar}
          >
            {!!session.identity.params.id && (
              <SessionPanelFrame raised>
                <ErrorBoundary fallback={(cause) => <SessionErrorFallback error={cause} sessionID={session.identity.params.id} />}>{sessionPanelContent()}</ErrorBoundary>
              </SessionPanelFrame>
            )}
            {windowDragEnabled(platform) && <SessionHeaderDrag pane={chat.current} gap={headerGap.current} />}

            {/* Hidden rather than unmounted: removing it makes the transcript frame the last child, and structural
                selectors in the transcript then restyle every element in it as the side panel starts to close. */}
            <div
              className={clsx({
                hidden: !screen.panel.resizable || fullSide,
              })}
              onPointerDown={() => screen.size.start()}
            >
              <ResizeHandle
                direction="horizontal"
                size={screen.panel.resizedWidth}
                min={SESSION_PANEL_WIDTH_MIN}
                max={screen.panel.max}
                onResize={(width) => {
                  screen.size.touch()
                  screen.panel.resize(width)
                }}
                onDraggingChange={setPanelResizing}
              />
            </div>
          </div>

          {(sideMotion.present || store.sideMounted) && (
            <div
              ref={(el) => { sidePresence.current = el ?? undefined }}
              data-slot="session-side-panel-presence"
              className={`z-0 min-w-0 h-full overflow-visible ${
                !sideMotion.present
                  ? // Out of the row, so a closed panel takes no space or gap.
                    "absolute inset-y-0 end-0 w-0 [content-visibility:hidden]"
                  : "relative flex-1"
              }`}
            >
              <div
                ref={(el) => { sideContent.current = el ?? undefined }}
                data-slot="session-side-panel-content"
                className="absolute inset-y-0 start-0 size-full [contain:layout_style] will-change-[opacity]"
              >
                <div data-slot="session-side-region" className="absolute inset-0 min-h-0 overflow-visible">
                  {store.sideMounted && (
                    <div data-slot="session-side-region-presence" className="absolute inset-0">
                      <SideRegion
                        screen={props.screen}
                        view={props.view}
                        region={region}
                        sidebar={sidebar}
                        present={sideMotion.present}
                        size={screen.size}
                        full={fullSide}
                        drag={drag}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Hidden rather than unmounted while the user hides it, so its terminals keep their screens. */}
        {isDesktop && !!session.identity.params.id && bottomTabs && (
          <div
            data-slot="session-bottom-pane"
            className={clsx("relative shrink-0 min-h-0", {
              hidden: !bottomOpen,
            })}
            style={{
              height: `${session.layout.view.bottom.height}px`,
            }}
          >
            <div onPointerDown={() => screen.size.start()}>
              <ResizeHandle
                className="-top-1"
                direction="vertical"
                edge="start"
                size={session.layout.view.bottom.height}
                min={BOTTOM_PANE_HEIGHT_MIN}
                max={typeof window === "undefined" ? 600 : Math.round(window.innerHeight * 0.7)}
                onResize={(height) => {
                  screen.size.touch()
                  session.layout.view.bottom.resize(height)
                }}
                onDraggingChange={setPanelResizing}
              />
            </div>
            <section
              id="bottom-panel"
              aria-label={language.t("session.panel.bottom")}
              inert={!bottomOpen || undefined}
              className="size-full min-w-0 flex flex-col overflow-hidden bg-v2-background-bg-base rounded-[10px] shadow-[var(--v2-elevation-raised)]"
            >
              <PaneTabs
                pane={region.pane("bottom")}
                region={region}
                view={props.view}
                screen={props.screen}
                sidebar={sidebar}
                shown={bottomOpen}
                present={bottomOpen}
                animate={() => !screen.size.active}
                drag={drag}
                end={
                  <Tooltip value={language.t("session.panel.bottom.hide")} placement="bottom">
                    <IconButton
                      icon={<Icon name="chevron-down" />}
                      variant="ghost-muted"
                      size="large"
                      aria-label={language.t("session.panel.bottom.hide")}
                      onClick={() => session.layout.view.bottom.setOpened(false)}
                    />
                  </Tooltip>
                }
              />
            </section>
          </div>
        )}
      </div>
      <drag.Layer />
    </>
  )
}
const BOTTOM_PANE_HEIGHT_MIN = 120

/** Shown while a session's history is still loading, so the transcript is revealed once instead of filling in. */
function SessionHistoryLoading() {
  const language = useLanguage()
  return (
    <div data-component="session-history-loading" className="flex size-full flex-col">
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-0 flex-1 items-center justify-center gap-2 pb-10 text-[13px] leading-[var(--line-height-compact)] text-v2-text-text-muted"
      >
        <Loader />
        <span>{language.t("session.history.loading")}</span>
      </div>
    </div>
  )
}
