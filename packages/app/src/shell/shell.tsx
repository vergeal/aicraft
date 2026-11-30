/** @jsxImportSource react */
import { useMediaQuery } from "@aicraft/ui/use-media-query"
import { Suspense, lazy, useEffect, useMemo, useRef, useState, ReactNode } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { useDialog } from "@aicraft/ui/context/dialog"
import { ToastRegion } from "@/shell/notifications/toast"
import { UploadToastHost } from "@/composer/attachments/uploads"
import { useSettings } from "@/settings/model"
import { preloadSettings } from "@/settings/preload"
import { PluginServerCover } from "@/runtime/plugin/server-shell"
import { PluginSlot } from "@/runtime/plugin/render"
import { COMMAND_SEARCH_ID, useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import { useTabs, type DraftTab } from "@/shell/tabs/tabs"
import { useLayout } from "@/shell/state/layout"
import { useLocation, useNavigate } from "react-router"
import { ResizeHandle } from "@aicraft/ui/resize-handle"
import { DestinationToggle } from "@/shell/titlebar/destination-toggle"
import { createSessionInbox } from "@/shell/titlebar/inbox-model"
import { ExploreInstalledProvider } from "@/explore/installed"
import { InboxProvider } from "@/inbox/context"
import { KnowledgeProvider } from "@/knowledge/context"
import { ScheduledProvider } from "@/scheduled/context"
import { ReplicaSidebar } from "./replica/sidebar"
import { ReplicaTitleBar } from "./replica/titlebar"
import "./replica/replica.css"
const DraftPage = lazy(() =>
  import("@/new-session/route").then((module) => ({
    default: module.DraftPage,
  })),
)
export const sidebarToggleCommand = {
  id: "sidebar.toggle",
  keybind: "mod+shift+b",
}

/**
 * The replica frame is two full-height columns: the navigation sidebar on the left and the content on the right,
 * separated by a hairline instead of a card edge. Pages keep their routes and data; the empty home route shows the
 * new-conversation welcome.
 */
export default function Layout(props: ParentProps) {
  return (
    <InboxProvider>
      <ScheduledProvider>
        <KnowledgeProvider>
          <ExploreInstalledProvider>
            <ReplicaLayer {...props} />
          </ExploreInstalledProvider>
        </KnowledgeProvider>
      </ScheduledProvider>
    </InboxProvider>
  )
}

/**
 * Home is the new-chat page itself: the welcome header and the composer, rendered in place instead of a
 * separate welcome screen. It opens the most recent draft, or starts one when none is open.
 */
function HomeNewChat() {
  const tabs = useTabs()
  const global = useGlobal()
  const [draft, setDraft] = useState<DraftTab | undefined>(undefined)
  const first = global.servers.list()[0]
  // Read during render so the effect below re-runs when the controller appears, not on every render.
  const directory = first
    ? (() => {
        const ctx = global.serverCtx(ServerConnection.key(first))
        return ctx?.projects.last()?.worktree ?? ctx?.projects.list[0]?.worktree
      })()
    : undefined
  /*
   * Both a hydrated tab list and a running server are needed, and either can arrive after the first render; a
   * mount-only effect would return before them and never open the new-chat draft.
   */
  useEffect(() => {
    if (!tabs.ready) return
    const open = tabs.store.findLast((tab): tab is DraftTab => tab.type === "draft")
    if (open) {
      setDraft(open)
      return
    }
    if (!first || !directory) return
    void tabs
      .newDraft(
        {
          server: ServerConnection.key(first),
          directory,
        },
        undefined,
        undefined,
        {
          navigate: false,
        },
      )
      .then((tab) => setDraft(tab))
  }, [tabs.ready, first === undefined, directory])
  return (
    draft && (
      <Suspense>
        <DraftPage draft={draft} />
      </Suspense>
    )
  )
}
function ReplicaLayer(props: ParentProps) {
  const preferences = useSettings()
  const command = useCommand()
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const layout = useLayout()
  const navigate = useNavigate()
  const location = useLocation()
  /**
   * The routed page, resolved once per URL.
   *
   * `props.children` is a getter: every read re-runs the route's JSX and hands back new nodes. `Suspense`
   * reads that getter inside its own effect, so any signal the route touches — including a plugin pushing
   * its own state while opening another conversation — made the boundary drop the current page, wait, and
   * mount the new one: a visible blank frame on every switch. Resolving the nodes once and handing `Suspense`
   * a plain reference keeps the page it already has, and the URL key still rebuilds it on real navigation.
   */
  const pageKey = `${location.pathname}${location.search}${location.hash}`
  const pageCache = useRef<{
    key: string
    node: ReactNode
  } | undefined>(undefined)
  const page = useMemo(() => {
    if (pageCache.current?.key === pageKey) return pageCache.current.node
    const content = (() => props.children)()
    const node = <Suspense>{content}</Suspense>
    pageCache.current = {
      key: pageKey,
      node,
    }
    return node
  }, [pageKey])
  const mobile = useMediaQuery("(max-width: 767px)")
  const sessionInbox = createSessionInbox()
  const pendingInbox = sessionInbox.entries.filter(
    (entry) => entry.status === "approval" || entry.status === "input" || entry.status === "failed",
  ).length

  // The v6 column is 300px until dragging pins an explicit width, so the resize handle starts from the width
  // the sidebar is really laid out at instead of snapping to another value on the first move.
  // Every desktop window sits on a system material, so the page root drops its opaque theme fill and the translucent
  // frame shows the desktop instead: macOS vibrancy, Windows acrylic, and the compositor's blur on Linux. Web keeps
  // the painted background, because a browser tab has no material behind it.
  useEffect(() => {
    document.documentElement.dataset.replicaWindow = platform.platform === "desktop" ? "translucent" : "opaque"

    // The frame height differs per OS, so the stylesheet sizes the window bar from the platform, not the viewport.
    if (platform.platform === "desktop" && platform.os) document.documentElement.dataset.os = platform.os
  }, [])

  // The traffic lights sit in the window bar's left segment. That segment starts at the window's top edge and is a
  // fixed 44px tall, so the buttons' centre is always 22px down and needs no DOM measurement.
  const mac = () => platform.platform === "desktop" && platform.os === "macos"
  useEffect(() => {
    if (!mac()) return
    const scale = platform.webviewZoom?.() ?? 1
    void platform.setTrafficLightsPosition?.({
      x: 14,
      y: Math.round(22 * scale - 7),
    })
  }, [])

  // Hand the buttons back at the window's default position when the shell unmounts.
  useEffect(() => {
    return () => {
      if (!mac()) return
      void platform.setTrafficLightsPosition?.({
        x: 14,
        y: 14,
      })
    }
  }, [])

  // Settings arrives as one lazy route chunk. Warm it once the shell has settled, so a menu or a keybind opens it
  // without the chunk's first download, while startup keeps the network and the main thread to itself.
  // The home welcome and `/new-session` share one more lazy chunk. Warm that one just after the first frame: the window
  // bar paints before the route resolves, so without it the first new conversation shows the coloured bar and then
  // waits for the download, while every later one opens immediately.
  useEffect(() => {
    const draft = setTimeout(() => void import("@/new-session/route"), 200)
    const settings = setTimeout(preloadSettings, 1500)
    return () => {
      clearTimeout(draft)
      clearTimeout(settings)
    }
  }, [])
  const sidebarWidth = () => preferences.appearance.sidebarWidth
  const [resizing, setResizing] = useState(false)
  // The handle clamps while dragging; clamp again so an edited store cannot push the column out of range.
  const sidebarSize = () => Math.min(Math.max(sidebarWidth(), 220), 480)
  const root = useRef<HTMLDivElement | null>(null)
  let draggingWidth: number | undefined
  let frame = 0

  // Dragging writes the slot's own flex-basis, coalesced to one write per frame. The root variable is left alone:
  // changing an inherited custom property invalidates the whole tree's style, which is the cost this avoids.
  const writeSidebarWidth = (width: number) => {
    const next = Math.round(width / 2) * 2
    if (next === draggingWidth) return
    draggingWidth = next
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (draggingWidth === undefined) return
      const slot = root.current?.querySelector<HTMLElement>('[data-slot="replica-sidebar-slot"]')
      if (slot) slot.style.flexBasis = showSidebar() ? `${draggingWidth}px` : "0px"

      // The window bar's left segment shares the column's width, so it follows the same frame write.
      const bar = root.current?.querySelector<HTMLElement>('[data-slot="replica-titlebar-side"]')
      if (bar) bar.style.flexBasis = draggingWidth ? `${draggingWidth}px` : "0px"
    })
  }
  const commitSidebarWidth = () => {
    if (frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
    const width = draggingWidth
    draggingWidth = undefined

    // Commit the width. The slot's own style now carries it, so the store write is the only hand-off needed: removing
    // the inline value here would drop the column back to the stylesheet's default for a frame.
    if (width !== undefined) preferences.appearance.setSidebarWidth(width)
  }

  // Every column follows the pointer live: the sidebar slot and the main column are flex items, so both reflow each
  // frame of the drag and land where the pointer leaves them. No extra variable is written for the topbar, which now
  // lives inside the content column and follows it for free.
  const onDraggingChange = (value: boolean) => {
    setResizing(value)
    if (!value) commitSidebarWidth()
  }
  useEffect(() => {
    return () => {
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])
  const sidebarOpen = () => preferences.appearance.sidebarOpen
  const toggleSidebar = () => preferences.appearance.setSidebarOpen(!sidebarOpen())
  // Settings ships its own category column and search, so the navigation sidebar would duplicate it.
  const showSidebar = () => !mobile && sidebarOpen() && layout.route.type !== "settings"
  const welcome = () => layout.route.type === "home"
  // A new chat keeps the window bar as a draggable strip only: no history controls, title or usage readout above the
  // welcome, so the empty state starts at the brand mark instead of under a toolbar.
  const empty = () => welcome() || layout.route.type === "draft"
  const settingsOpen = () => layout.route.type === "settings"
  command.register("sidebar", () => [
    {
      ...sidebarToggleCommand,
      title: language.t("command.sidebar.toggle"),
      category: language.t("command.category.view"),
      onSelect: toggleSidebar,
    },
  ])
  const destinations = [
    {
      id: "destination.home",
      path: "/",
      titleKey: "home.title",
      keybind: "mod+1",
    },
    {
      id: "destination.inbox",
      path: "/inbox",
      titleKey: "inbox.title",
      keybind: "mod+2",
    },
    {
      id: "destination.knowledge",
      path: "/knowledge",
      titleKey: "knowledge.title",
      keybind: "mod+3",
    },
    {
      id: "destination.scheduled",
      path: "/scheduled",
      titleKey: "scheduled.title",
      keybind: "mod+4",
    },
  ] as const
  command.register("destinations", () =>
    destinations.map((item) => ({
      id: item.id,
      title: language.t(item.titleKey),
      category: language.t("command.category.view"),
      keybind: item.keybind,
      onSelect: () => navigate(item.path),
    })),
  )
  command.register("palette", () => [
    {
      id: "command.palette",
      title: language.t("command.palette"),
      hidden: true,
      onSelect: async () => {
        const { Spotlight } = await import("@/shell/commands/spotlight")
        void dialog.show(() => <Spotlight />)
      },
    },
  ])
  command.register("commands", () => [
    {
      id: COMMAND_SEARCH_ID,
      title: language.t("command.commands.search"),
      category: language.t("command.category.view"),
      onSelect: async () => {
        const { DialogCommandSearch } = await import("@/shell/commands/command-search")
        void dialog.show(() => <DialogCommandSearch />)
      },
    },
  ])
  return (
    <div
      ref={root}
      data-replica
      className="relative flex min-h-0 min-w-0 flex-1 select-none flex-col [&_input]:select-text [&_textarea]:select-text [&_[contenteditable]]:select-text"
      data-resizing={resizing ? "" : undefined}
      style={
        {
          /* Every desktop window fills the workspace to the window edges and keeps only a rounded top-left corner, the
         way the reference apps do. The values live on the shell root so the sidebar hairline and the workspace share
         one origin. Web squares off instead: it has no window frame to align against. */
          "--shell-inline-inset": "0px",
          "--shell-top-inset": "0px",
          "--shell-bottom-inset": "0px",
          "--shell-panel-radius": "0px",
        } as React.CSSProperties
      }
    >
      {/* DEBUG guide (kept for future alignment checks): a line through the traffic lights' centre. The lights are
          native and sit at y = 16 * zoom - 7 (14pt tall), which puts their centre at CSS 16px. Uncomment to show it.
       <Show when={mac()}>
        <div
          data-slot="traffic-light-guide"
          aria-hidden="true"
          class="pointer-events-none absolute inset-x-0 z-[999] h-px bg-[#ff2d92]"
          style={{ top: "16px" }}
        />
       </Show>
       */}

      {/* Settings is a full-workspace surface: it draws its own page heading, so the window bar would only push
          it down and repeat the title one row above it. */}
      {!settingsOpen() && (
        <ReplicaTitleBar sidebarOpen={showSidebar()} width={showSidebar() ? sidebarSize() : 0} empty={empty()} />
      )}

      <div data-slot="replica-shell">
        <div
          data-slot="replica-sidebar-slot"
          data-collapsed={showSidebar() ? undefined : ""}
          className="relative flex min-h-0 min-w-0"
          /* The width stays on the slot itself. An inherited custom property on the shell root invalidated the style of
         every element in the window on each toggle, so a collapse or expand restyled the whole transcript. */ style={{
            flexBasis: showSidebar() ? `${sidebarSize()}px` : "0px",
          }}
        >
          <ReplicaSidebar />
          {showSidebar() && (
            <ResizeHandle
              direction="horizontal"
              edge="end"
              size={sidebarSize()}
              min={220}
              max={480}
              onResize={writeSidebarWidth}
              onDraggingChange={onDraggingChange}
            />
          )}
        </div>

        <main
          data-slot="replica-main"
          data-ui="main-workspace"
          data-empty={empty() ? "" : undefined}
          className="relative flex min-h-0 min-w-0 flex-col"
        >
          {welcome() ? <HomeNewChat /> : <PluginServerCover>{page}</PluginServerCover>}
        </main>
      </div>

      {mobile && (
        <nav
          data-slot="destination-bar"
          className="relative z-10 flex shrink-0 items-stretch border-t border-[var(--color-divider)] bg-[var(--color-titlebar)] px-2 pt-1 pb-[env(safe-area-inset-bottom,0px)] [height:calc(52px+env(safe-area-inset-bottom,0px))] [&_[data-slot=destination-toggle]]:h-full [&_button]:h-full"
        >
          <DestinationToggle
            pressed={(id) => layout.route.type === id}
            pending={pendingInbox}
            onSelect={(id) => navigate(id === "home" ? "/" : `/${id}`)}
          />
        </nav>
      )}

      <div data-slot="composer-touch-bar-mount" className="order-last shrink-0" />
      <PluginSlot at="window.bottom" input={{}} />
      <ToastRegion />
      <UploadToastHost />
    </div>
  )
}
