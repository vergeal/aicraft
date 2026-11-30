/** @jsxImportSource react */
import { clsx } from "clsx"
import { usePlatform } from "@/runtime/platform/platform"
import { useEffect, useRef, useState } from "react"
import { useResizeObserver } from "@aicraft/ui/react"
import { createSetStore } from "@/runtime/persistence/set-store"
import { createStore } from "@aicraft/ui/state"
import { useStoreValue } from "@aicraft/ui/state/react"
import { DragDropProvider, PointerSensor } from "@dnd-kit/react"
import { isSortable, useSortable } from "@dnd-kit/react/sortable"
import { Accessibility, AutoScroller, Feedback, PointerActivationConstraints } from "@dnd-kit/dom"
import { RestrictToHorizontalAxis, RestrictToVerticalAxis } from "@dnd-kit/abstract/modifiers"
import { RestrictToElement } from "@dnd-kit/dom/modifiers"
import { arrayMove } from "@/runtime/array-move"
import { tabHref, tabKey, type SessionTab, type Tab, useTabs } from "@/shell/tabs/tabs"
import { ServerConnection } from "@/runtime/server/registry"
import { DraftTabItem, TabNavItem, type TabCloseActions } from "@/shell/titlebar/tab-nav"
import { useGlobal, useServerCtx, type ServerCtx } from "@/runtime/server/runtime"
import { useLanguage } from "@/runtime/i18n/language"
import { useCommand } from "@/shell/commands/command"
import { usePinnedSessions } from "@/session/pins"
import { useSessionTabAvatarState } from "@/shell/layout/project-avatar-state"
import { createTabComposerState } from "@/composer/persistence"
import { base64Encode } from "@aicraft/util/encode"
import { showToast } from "@/shell/notifications/toast"
import { adjacentTabKey, mergeVisibleTabOrder } from "./tab-order"
import { useDialog } from "@aicraft/ui/context/dialog"
import { ConfirmDialog } from "@aicraft/ui/confirm-dialog"
import { sessionTreeIDs } from "@/session/requests/session-request-tree"
import { sessionTitle } from "@/session/title"
import { errorMessage } from "@/shell/layout/helpers"
import { notifySessionTabsRemoved } from "./session-events"
import { setSidebarUnread } from "@/shell/sidebar-peek"
import type { SessionInfo } from "@aicraft/client/promise"
export const previousSessionCommand = {
  id: "session.previous",
  keybind: "alt+arrowup",
}
export const nextSessionCommand = {
  id: "session.next",
  keybind: "alt+arrowdown",
}
function SessionTabSlot(
  props: TabCloseActions & {
    tab: SessionTab
    id: string
    index: number
    active: boolean
    orientation: "horizontal" | "vertical"
    session: SessionInfo | undefined
    preparing: boolean
    unread: boolean
    attention: boolean
    loading: boolean
    fallbackTitle?: string
    fallbackDirectory?: string
    onRename: (title: string) => Promise<void>
    onDelete: () => void
    onSessionSettings?: () => void
    onNavigate: (element: HTMLDivElement) => void
    onIntent: (hovered: boolean) => void
  },
) {
  const sortable = useSortable({
    get id() {
      return props.id
    },
    get index() {
      return props.index
    },
  })
  const ref = useRef<HTMLDivElement | null>(null)
  return (
    <div
      ref={sortable.ref}
      data-titlebar-tab-slot
      data-tab-key={props.id}
      data-active={props.active}
      data-orientation={props.orientation}
      className={clsx("relative flex", {
        "w-56 min-w-7 max-w-56 flex-shrink": props.orientation === "horizontal",
        "w-full shrink-0": props.orientation === "vertical",
      })}
      onPointerEnter={() => props.onIntent(true)}
      onPointerLeave={() => props.onIntent(false)}
    >
      <TabNavItem
        ref={(el) => {
          ref.current = el
        }}
        href={tabHref(props.tab)}
        server={props.tab.server}
        session={props.session}
        preparing={props.preparing}
        unread={props.unread}
        attention={props.attention}
        loading={props.loading}
        fallbackTitle={props.fallbackTitle}
        fallbackDirectory={props.fallbackDirectory}
        onRename={props.onRename}
        onDelete={props.onDelete}
        onSessionSettings={props.onSessionSettings}
        onNavigate={() => {
          if (ref.current) props.onNavigate(ref.current)
        }}
        onClose={props.onClose}
        onCloseOthers={props.onCloseOthers}
        onCloseAfter={props.onCloseAfter}
        active={props.active}
        dragging={sortable.isDragSource}
        orientation={props.orientation}
      />
    </div>
  )
}
function SessionTabEntry(
  props: TabCloseActions & {
    tab: SessionTab
    currentTab?: Tab
    id: string
    index: number
    active: boolean
    highlightActive?: boolean
    orientation: "horizontal" | "vertical"
    serverCtx: ServerCtx | undefined
    onSessionSettings: (server: ServerConnection.Key, session: SessionInfo) => void
    onVisibleChange: (visible: boolean) => void
    onUnreadChange: (unread: boolean) => void
    onNavigate: (element: HTMLDivElement) => void
  },
) {
  // Composer stores are persisted per tab, which needs the platform's draft store.
  const platform = usePlatform()
  const tabs = useTabs()
  const language = useLanguage()
  const dialog = useDialog()
  // All four are derived per render: a tab whose session loads later must repaint, and its server can change.
  const sdk = props.serverCtx?.sdk ?? null
  const pending = tabs.pendingSession(props.tab.server, props.tab.sessionId)
  const cachedSession = props.serverCtx?.data.session.get(props.tab.sessionId)
  const persisted = tabs.info[props.id]
  const status = useSessionTabAvatarState(
    () => props.tab.server,
    () => props.tab.sessionId,
    () => true,
  )

  // A busy session shows its progress indicator instead of the unread dot.
  const unread = status.unread && !status.loading
  // The session's row: the persisted title first, the loaded session once it arrives.
  const needsLoad = () => {
    if (pending || (!props.active && persisted?.title)) return undefined
    const ctx = props.serverCtx
    return ctx ? { id: props.tab.sessionId, ctx } : undefined
  }
  const [loadedSession, setLoadedSession] = useState<SessionInfo | undefined>(undefined)
  const [loadingSession, setLoadingSession] = useState(false)
  const want = needsLoad()
  useEffect(() => {
    if (!want) {
      setLoadedSession(undefined)
      return
    }
    let cancelled = false
    setLoadingSession(true)
    void want.ctx.data.session
      .sync(want.id)
      .then(() => (cancelled ? undefined : want.ctx.data.session.get(want.id)))
      .catch(() => undefined)
      .then((next) => {
        if (cancelled) return
        setLoadedSession(next)
        setLoadingSession(false)
      })
    return () => {
      cancelled = true
    }
  }, [want?.id, want?.ctx])
  const session = pending ? undefined : (cachedSession ?? loadedSession)
  const missingSession = !pending && !!props.serverCtx && !loadingSession && !session
  // Derived every render: all four inputs are live reads (the session store, the load state, the persisted title),
  // so a memo buys nothing and risks holding a stale answer.
  const visible = !!pending || !!session || missingSession || !!persisted?.title
  const rename = async (title: string) => {
    const value = session
    const ctx = props.serverCtx
    if (!value || !ctx) return
    ctx.data.session.remember({
      ...value,
      title,
    })
    try {
      await ctx.sdk.api.session.update({
        sessionID: value.id,
        title,
      })
    } catch (err) {
      const current = session
      const currentCtx = props.serverCtx

      // A newer rename may have replaced this title while the save was in flight.
      if (current && currentCtx && current.title === title)
        currentCtx.data.session.remember({
          ...current,
          title: value.title,
        })
      showToast({
        title: language.t("common.requestFailed"),
        description: err instanceof Error ? err.message : undefined,
      })
    }
  }
  const remove = async () => {
    const value = session
    const ctx = props.serverCtx
    if (!value || !ctx) return
    const ids = sessionTreeIDs(ctx.data.session.list(), value.id)
    try {
      await ctx.data.session.remove(value.id)
      notifySessionTabsRemoved({
        server: props.tab.server,
        directory: value.location.directory,
        sessionIDs: ids,
      })
    } catch (cause) {
      showToast({
        title: language.t("session.delete.failed.title"),
        description: errorMessage(cause, language.t("session.delete.failed.title")),
      })
    }
  }
  useEffect(() => props.onVisibleChange(visible), [visible])
  useEffect(() => props.onUnreadChange(unread), [unread])
  useEffect(() => {
    const ctx = props.serverCtx
    const id = props.tab.sessionId
    if (
      pending ||
      !ctx ||
      props.active ||
      ctx.data.session.missing(id) ||
      (!session && !persisted?.title) ||
      ctx.sdk.connection.status() !== "connected"
    )
      return
    const current = props.currentTab
    if (current?.type === "session" && current.server === props.tab.server && current.sessionId !== id) {
      const active = ctx.data.session.get(current.sessionId)
      if (
        !active ||
        ctx.data.location.agent.list(active.location) === undefined ||
        ctx.data.location.provider.list(active.location) === undefined ||
        ctx.data.location.model.list(active.location) === undefined ||
        ctx.data.location.skill.list(active.location) === undefined
      )
        return
    }
    const running = [id, ...ctx.data.session.family(id)].some(
      (sessionID) => ctx.data.session.status(sessionID) === "running",
    )
    const timer = window.setTimeout(
      () =>
        void Promise.allSettled([
          ctx.data.session.sync(id, {
            children: true,
          }),
          // The selected timeline loads the transcript; inactive tabs need metadata and the inbox,
          // whose waiting work keeps the tab busy. Only a running session can wait on a permission
          // or form, and reading either boots the session's location on the server.
          ...(running ? [ctx.data.session.permission.sync(id), ctx.data.session.form.sync(id)] : []),
          ctx.data.session.pending.sync(id),
        ]),
      300 + props.index * 50,
    )
    // Cancel the pending sync when the deps change or the row unmounts; a nested effect cannot be returned from.
    return () => window.clearTimeout(timer)
  }, [pending, session, persisted])

  // A pointer resting on a tab usually clicks it next, so its transcript loads during the dwell. Passing over loads nothing.
  // The timer outlives a render: a plain `let` reset it on every pass, so the unmount cleanup cancelled nothing.
  const intent = useRef<number | undefined>(undefined)
  const hover = (hovered: boolean) => {
    window.clearTimeout(intent.current)
    const ctx = props.serverCtx
    const value = session
    if (!hovered || !ctx || !value || props.active || ctx.sdk.connection.status() !== "connected") return
    intent.current = window.setTimeout(() => void ctx.data.session.message.sync(value.id).catch(() => undefined), 100)
  }
  useEffect(() => {
    return () => window.clearTimeout(intent.current)
  }, [])
  useEffect(() => {
    const value = session
    if (!value) return
    tabs.rememberSessionInfo(
      props.tab,
      value,
      props.serverCtx?.data.session.message.list(value.id).some((message) => message.type === "user") ?? false,
    )
    const current = sdk
    if (!current) return
    createTabComposerState(tabs, props.tab, current.scope, {
      dir: base64Encode(value.location.directory),
      id: value.id,
    }, {
      platform,
    })
  }, [session, sdk])
  return (
    visible && (
      <SessionTabSlot
        tab={props.tab}
        id={props.id}
        index={props.index}
        active={props.active && props.highlightActive !== false}
        orientation={props.orientation}
        session={session}
        preparing={!!pending}
        unread={unread}
        attention={status.attention}
        loading={status.loading}
        fallbackTitle={
          pending
            ? language.t("session.tab.session")
            : (persisted?.title ?? (missingSession ? language.t("session.tab.unknown") : undefined))
        }
        fallbackDirectory={pending?.draft.directory ?? persisted?.directory}
        onRename={rename}
        onDelete={() => {
          const value = session
          const ctx = props.serverCtx
          const children = value && ctx ? sessionTreeIDs(ctx.data.session.list(), value.id).length - 1 : 0
          void dialog.show(() => (
            <ConfirmDialog
              title={language.t("session.delete.title")}
              description={language.t("session.delete.confirm", {
                name: sessionTitle(value?.title) ?? language.t("session.tab.session"),
              })}
              details={children > 0 ? [language.plural("session.delete.details.sessions", children)] : undefined}
              confirmLabel={language.t("session.delete.button")}
              cancelLabel={language.t("common.cancel")}
              tone="danger"
              onConfirm={() => void remove()}
            />
          ))
        }}
        onSessionSettings={() => {
          const value = session
          if (value) props.onSessionSettings(props.tab.server, value)
        }}
        onNavigate={props.onNavigate}
        onClose={props.onClose}
        onCloseOthers={props.onCloseOthers}
        onCloseAfter={props.onCloseAfter}
        onIntent={hover}
      />
    )
  )
}
function DraftTabSlot(
  props: TabCloseActions & {
    tab: Extract<
      Tab,
      {
        type: "draft"
      }
    >
    id: string
    index: number
    active: boolean
    orientation: "horizontal" | "vertical"
    title: string
    onNavigate: (element: HTMLDivElement) => void
  },
) {
  const sortable = useSortable({
    get id() {
      return props.id
    },
    get index() {
      return props.index
    },
  })
  const ref = useRef<HTMLDivElement | null>(null)
  return (
    <div
      ref={sortable.ref}
      data-titlebar-tab-slot
      data-tab-key={props.id}
      data-active={props.active}
      data-orientation={props.orientation}
      className={clsx("relative flex", {
        "w-56 min-w-7 max-w-56 flex-shrink": props.orientation === "horizontal",
        "w-full shrink-0": props.orientation === "vertical",
      })}
    >
      <DraftTabItem
        ref={(el) => {
          ref.current = el
        }}
        href={tabHref(props.tab)}
        title={props.title}
        onNavigate={() => {
          if (ref.current) props.onNavigate(ref.current)
        }}
        onClose={props.onClose}
        onCloseOthers={props.onCloseOthers}
        onCloseAfter={props.onCloseAfter}
        active={props.active}
        dragging={sortable.isDragSource}
        orientation={props.orientation}
      />
    </div>
  )
}
/**
 * One row of the tab strip.
 *
 * It is a component of its own because the strip used to call `useServerCtx` (and an effect registering the tab's
 * element) inside `props.tabs.map(...)`. A hook inside a loop follows the tab count, so opening or closing a tab
 * changed the hook count and React threw. Each row now owns its own hook slots.
 */
function TitlebarTabRow(props: {
  tab: Tab
  id: string
  active: boolean
  currentTab: Tab | undefined
  highlightActive: boolean | undefined
  orientation: "horizontal" | "vertical"
  visibleTabs: Tab[]
  tabRefs: Map<string, () => HTMLDivElement | undefined>
  onVisibleChange: (visible: boolean) => void
  onUnreadChange: (unread: boolean) => void
  onSessionSettings: (server: ServerConnection.Key, session: SessionInfo) => void
  onNavigate: (tab: Tab, el?: HTMLDivElement) => void
  onClose: (tab: Tab) => void
  onCloseTabs: (tabs: Tab[], keep: Tab) => void
}) {
  const language = useLanguage()
  const global = useGlobal()
  const tab = props.tab
  const id = props.id
  const visibleIndex = () => props.visibleTabs.findIndex((item) => tabKey(item) === id)
  const others = () => props.visibleTabs.filter((item) => tabKey(item) !== id)
  const after = () => props.visibleTabs.slice(visibleIndex() + 1)
  const closeOthers = () => props.onCloseTabs(others(), tab)
  const closeAfter = () => props.onCloseTabs(after(), tab)
  // Registered once per render pass, before the rows mount: the map is stable, so the lookup written here stays.
  const element = () => props.tabRefs.get(id)?.() ?? undefined
  props.tabRefs.set(id, element)
  // Drop this row's element lookup when it unmounts, so a closed tab's key cannot resolve a stale element. The id
  // belongs to this row, so the delete is unconditional: `element` is a fresh closure each render and comparing
  // against it would never match the one the map holds.
  useEffect(() => {
    const refs = props.tabRefs
    return () => {
      refs.delete(id)
    }
  }, [props.tabRefs, id])
  const serverCtx = useServerCtx(() => {
    if (tab.type !== "session") return
    return global.servers.list().find((item) => ServerConnection.key(item) === tab.server)
  })
  if (tab.type === "session") {
    return (
      <SessionTabEntry
        tab={tab}
        currentTab={props.currentTab}
        id={id}
        index={visibleIndex()}
        active={props.active}
        highlightActive={props.highlightActive}
        orientation={props.orientation}
        serverCtx={serverCtx()}
        onVisibleChange={props.onVisibleChange}
        onUnreadChange={props.onUnreadChange}
        onSessionSettings={props.onSessionSettings}
        onNavigate={(element) => {
          props.onNavigate(tab, element)
        }}
        onClose={() => props.onClose(tab)}
        onCloseOthers={others().length ? closeOthers : undefined}
        onCloseAfter={after().length ? closeAfter : undefined}
      />
    )
  }
  return (
    <DraftTabSlot
      tab={tab}
      id={id}
      index={visibleIndex()}
      active={props.active && props.highlightActive !== false}
      orientation={props.orientation}
      title={language.t("session.tab.session")}
      onNavigate={(element) => {
        props.onNavigate(tab, element)
      }}
      onClose={() => props.onClose(tab)}
      onCloseOthers={others().length ? closeOthers : undefined}
      onCloseAfter={after().length ? closeAfter : undefined}
    />
  )
}
export function TitlebarTabStrip(props: {  orientation?: "horizontal" | "vertical"
  highlightActive?: boolean
  tabs: Tab[]
  currentTab: Tab | undefined
  onSessionSettings: (server: ServerConnection.Key, session: SessionInfo) => void
  onNavigate: (tab: Tab, el?: HTMLDivElement) => void
  onClose: (tab: Tab) => void
  onCloseTabs: (tabs: Tab[], keep: Tab) => void
  onReorder: (keys: string[]) => void
}) {
  const language = useLanguage()
  const command = useCommand()
  const vertical = () => props.orientation === "vertical"
  const listRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  // Each vertical edge feathers by as much as there is left to scroll past it, so it appears and leaves without a jump.
  // The four stores below outlive a render: they hold measurement and visibility state that a re-render must not
  // reset.
  const stores = useRef<{
    fade: ReturnType<typeof createStore<{ top: number; bottom: number }>>
    visibility: ReturnType<typeof createStore<Record<string, boolean>>>
    unread: ReturnType<typeof createStore<Record<string, boolean>>>
  } | undefined>(undefined)
  if (!stores.current)
    stores.current = {
      fade: createStore({ top: 0, bottom: 0 }),
      visibility: createStore<Record<string, boolean>>({}),
      unread: createStore<Record<string, boolean>>({}),
    }
  // Subscribed, not read: `liveStore` hands back the current value without subscribing, so a measurement written here
  // never repainted the edges, and a row's `visible` report never reached `visibleTabs` below — new tabs stayed hidden.
  const fadeStore = stores.current.fade
  const fade = useStoreValue(fadeStore)
  const setFade = createSetStore(fadeStore)
  const measureFade = () => {
    const scroll = scrollRef.current
    if (!scroll) return
    setFade({
      top: Math.min(16, Math.round(scroll.scrollTop)),
      bottom: Math.min(16, Math.max(0, Math.round(scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop))),
    })
  }
  useResizeObserver(() => [scrollRef.current, listRef.current], measureFade)
  const visibilityStore = stores.current.visibility
  const visibility = useStoreValue(visibilityStore)
  const setVisibility = createSetStore(visibilityStore)
  const unreadStore = stores.current.unread
  const unread = useStoreValue(unreadStore)
  const setUnread = createSetStore(unreadStore)
  const pins = usePinnedSessions()
  // Derived every render: `visibility` is a live store read (a tab paints once its row reports visible) and pins
  // change as the user pins. An empty-dependency memo froze the first render's list, so new tabs never appeared.
  const visibleTabs = (() => {
    const items = props.tabs.filter((tab) => tab.type === "draft" || visibility[tabKey(tab)])
    if (!vertical()) return items
    const pinned = new Set(pins.ids())
    if (pinned.size === 0) return items
    const isPinned = (tab: Tab) => tab.type === "session" && pinned.has(tab.sessionId)
    return [...items.filter(isPinned), ...items.filter((tab) => !isPinned(tab))]
  })()
  const visibleTabIds = () => visibleTabs.map(tabKey)

  // Tells the closed sidebar's toggle whether any row here shows its unread dot, which the current tab never does.
  // The answer is computed during render so the effect keys on the boolean: Solid tracked `unread[key]` inside the
  // effect, and a bare `[]` here only ever reported the first render's dots.
  const showSidebarUnread = vertical() && props.tabs.some((tab) => tab !== props.currentTab && !!unread[tabKey(tab)])
  useEffect(() => {
    if (!vertical()) return
    setSidebarUnread(showSidebarUnread)
    return () => setSidebarUnread(false)
  }, [showSidebarUnread])
  command.register("titlebar-tab-cycle", () => [
    {
      id: `tab.prev`,
      category: "tab",
      title: "",
      keybind: `mod+option+ArrowLeft,ctrl+shift+tab`,
      hidden: true,
      onSelect: () => selectAdjacentTab(-1),
    },
    {
      id: `tab.next`,
      category: "tab",
      title: "",
      keybind: `mod+option+ArrowRight,ctrl+tab`,
      hidden: true,
      onSelect: () => selectAdjacentTab(1),
    },
    {
      ...previousSessionCommand,
      category: language.t("command.category.session"),
      title: language.t("command.session.previous"),
      onSelect: () => selectAdjacentTab(-1),
    },
    {
      ...nextSessionCommand,
      category: language.t("command.category.session"),
      title: language.t("command.session.next"),
      onSelect: () => selectAdjacentTab(1),
    },
    {
      id: "session.previous.unseen",
      category: language.t("command.category.session"),
      title: language.t("command.session.previous.unseen"),
      keybind: "shift+alt+arrowup",
      onSelect: () => selectAdjacentTab(-1, (key) => !!unread[key]),
    },
    {
      id: "session.next.unseen",
      category: language.t("command.category.session"),
      title: language.t("command.session.next.unseen"),
      keybind: "shift+alt+arrowdown",
      onSelect: () => selectAdjacentTab(1, (key) => !!unread[key]),
    },
  ])

  // One registration numbers the visible tabs, so a reorder, a close or a tab coming into view never leaves two tabs
  // holding the same number while their owners update.
  // One map for the life of the strip: rows register their element lookup here, and a map rebuilt on each render
  // made every row's registration effect re-run and drop/re-add its entry.
  const tabRefs = useRef(new Map<string, () => HTMLDivElement | undefined>()).current
  command.register("titlebar-tab-numbers", () =>
    visibleTabs.slice(0, 9).map((tab, index) => ({
      id: `tab.${index + 1}`,
      category: "tab",
      title: "",
      keybind: `mod+${index + 1}`,
      hidden: true,
      onSelect: () => props.onNavigate(tab, tabRefs.get(tabKey(tab))?.()),
    })),
  )
  function selectAdjacentTab(offset: -1 | 1, include?: (key: string) => boolean) {
    const current = props.currentTab
    const key = adjacentTabKey(visibleTabIds(), current ? tabKey(current) : undefined, offset, include)
    const next = props.tabs.find((tab) => tabKey(tab) === key)
    if (next) props.onNavigate(next)
  }
  return (
    <div
      data-slot={vertical() ? "vertical-tabs" : "titlebar-tabs"}
      data-orientation={vertical() ? "vertical" : "horizontal"}
      className={clsx("relative min-w-0", {
        "min-h-0 overflow-hidden": vertical(),
      })}
    >
      <div
        ref={scrollRef}
        data-slot={vertical() ? "vertical-tabs-scroll" : "titlebar-tabs-scroll"}
        data-scrollable
        className={clsx("flex min-w-0 no-scrollbar [app-region:no-drag]", {
          "flex-row items-center gap-1.5 overflow-x-auto": !vertical(),
          "max-h-full flex-col overflow-y-auto overflow-x-hidden": vertical(),
        })}
        style={
          vertical()
            ? ({
                "--vertical-tabs-fade-top": `${fade.top}px`,
                "--vertical-tabs-fade-bottom": `${fade.bottom}px`,
              } as React.CSSProperties)
            : undefined
        }
        onScroll={() => {
          if (vertical()) measureFade()
        }}
      >
        <DragDropProvider
          sensors={[
            PointerSensor.configure({
              activationConstraints: (event) =>
                event.pointerType === "touch"
                  ? [
                      new PointerActivationConstraints.Distance({
                        value: 8,
                      }),
                    ]
                  : [
                      new PointerActivationConstraints.Distance({
                        value: 4,
                      }),
                    ],
              preventActivation: (event) =>
                event.target instanceof Element &&
                !!event.target.closest(
                  '[data-slot="tab-close"], [contenteditable="true"], [contenteditable="plaintext-only"]',
                ),
            }),
          ]}
          modifiers={[
            vertical() ? RestrictToVerticalAxis : RestrictToHorizontalAxis,
            RestrictToElement.configure({
              element: listRef.current ?? undefined,
            }),
          ]}
          plugins={(defaults) => [
            ...defaults.filter((plugin) => plugin !== Accessibility),
            AutoScroller.configure({
              acceleration: 8,
              threshold: vertical()
                ? {
                    x: 0,
                    y: 0.05,
                  }
                : {
                    x: 0.05,
                    y: 0,
                  },
            }),
            Feedback.configure({
              dropAnimation: null,
            }),
          ]}
          onDragStart={(event) => {
            const source = event.operation.source
            if (!source) return
            const tab = props.tabs.find((item) => tabKey(item) === source.id.toString())
            if (!tab) return
            if (vertical()) return
            const tabEl = source.element?.querySelector<HTMLDivElement>("[data-titlebar-tab]")
            props.onNavigate(tab, tabEl ?? undefined)
          }}
          onDragEnd={(event) => {
            const current = visibleTabIds()
            const source = event.operation.source
            if (event.canceled || !isSortable(source)) return
            const { initialIndex, index } = source
            if (initialIndex !== index) {
              props.onReorder(
                mergeVisibleTabOrder(
                  props.tabs.map(tabKey),
                  current,
                  arrayMove(current, source.initialIndex, source.index),
                ),
              )
            }
          }}
        >
          <div
            data-titlebar-tab-list
            data-orientation={vertical() ? "vertical" : "horizontal"}
            className={clsx("flex w-full min-w-0", {
              "flex-row items-center": !vertical(),
              "flex-col items-stretch": vertical(),
            })}
            ref={listRef}
          >
            {props.tabs.map((tab) => {
              const id = tabKey(tab)
              return (
                <TitlebarTabRow
                  key={id}
                  tab={tab}
                  currentTab={props.currentTab}
                  id={id}
                  active={props.currentTab === tab}
                  highlightActive={props.highlightActive}
                  orientation={vertical() ? "vertical" : "horizontal"}
                  visibleTabs={visibleTabs}
                  tabRefs={tabRefs}
                  onVisibleChange={(visible) => setVisibility(id, visible)}
                  onUnreadChange={(value) => setUnread(id, value)}
                  onSessionSettings={props.onSessionSettings}
                  onNavigate={props.onNavigate}
                  onClose={props.onClose}
                  onCloseTabs={props.onCloseTabs}
                />
              )
            })}
          </div>
        </DragDropProvider>
      </div>
      {!vertical() && (
        <>
          <div
            data-slot="titlebar-tabs-fade-left"
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 bg-[linear-gradient(to_right,var(--v2-background-bg-deep),transparent)]"
          />
          <div
            data-slot="titlebar-tabs-fade-right"
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 bg-[linear-gradient(to_left,var(--v2-background-bg-deep),transparent)]"
          />
        </>
      )}
    </div>
  )
}
