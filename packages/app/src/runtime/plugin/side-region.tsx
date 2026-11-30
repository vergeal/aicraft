/** @jsxImportSource react */
import { useMediaQuery } from "@aicraft/ui/use-media-query"
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { JSX, useEffect, useRef, ReactNode } from "react"
import { useMemo } from "react"
import { Accessor, useResizeObserver } from "@aicraft/ui/react"
import { createStore } from "@aicraft/ui/state"
import { useStoreOnce } from "@aicraft/ui/state/react"
import { createSetStore } from "@/runtime/persistence/set-store"
import { liveStore } from "@/runtime/persistence/live-store"
import { Tabs } from "@aicraft/ui/tabs"
import { IconButton } from "@aicraft/ui/icon-button"
import { Icon } from "@aicraft/ui/icon"
import { ResizeHandle } from "@aicraft/ui/resize-handle"
import { ChanghongLogo } from "@aicraft/ui/changhong-logo"
import { Keybind } from "@aicraft/ui/keybind"
import { Tooltip } from "@aicraft/ui/tooltip"
import { Menu } from "@aicraft/ui/menu"
import { type MountedSession, type SessionScreen, type PanelSidebar, type SessionPanelMenuItem } from "@aicraft/aix/gui"
import { useCommand } from "@/shell/commands/command"
import { guardClosingFocus, panelsMoving, setPanelResizing } from "@/shell/panel-motion"
import { useLanguage } from "@/runtime/i18n/language"
import { useLayout } from "@/shell/state/layout"
import { useSessionLayout } from "@/session/session-layout"
import type { Sizing } from "@/session/helpers"
import { ReplicaTitlebarActions, ReviewToggle } from "@/shell/replica/titlebar-actions"
import { PanelTrigger } from "./panel-trigger"
import { createSessionPanelMenuEntries, type SessionPanelMenuEntry } from "./panel-menu"
import { RegionContent, type Region, type RegionPane } from "./panels"
import { PluginSlot } from "./render"
import { createTabStripScroll } from "./tab-strip-scroll"
import { closedTabsModifier, type ClosedSideTab } from "./closed-tabs"
import { ClosedTabsSection, NewTabButton } from "./closed-tabs-view"
import type { PaneDrag } from "./pane-drag"
const PANE_HEIGHT_MIN = 120

/** The side region: the side pane, the pane split below it, and the inner sidebar. */
export function SideRegion(props: {
  view: MountedSession
  screen: SessionScreen
  region: Region
  sidebar: PanelSidebar
  present?: boolean
  size: Sizing
  /** Takes the whole content area while it shows a full panel: no card edge, and the conversation beside it is hidden. */
  full?: boolean
  drag: PaneDrag
}) {
  const layout = useLayout()
  const language = useLanguage()
  const { view, params } = useSessionLayout()
  const isDesktop = useMediaQuery("(min-width: 768px)")
  const tabsOpen = isDesktop && view.side.opened()
  const tabsVisible = tabsOpen || !!props.present
  // Once shown, the contents stay mounted while the region is hidden, so reopening doesn't rebuild them mid-flight.
  const mountedOnce = useRef(tabsVisible)
  if (tabsVisible) mountedOnce.current = true
  const contentMounted = mountedOnce.current
  const panelWidth = tabsVisible ? "auto" : "0px"

  // Opening the side region with no tabs shows a new tab view, once per opening and session. Keyed by the session, not
  // the item, whose object changes with every routed session. A view left from an earlier opening is shown again
  // rather than joined by another.
  const starting = tabsOpen && layout.ready() && props.region.empty ? props.view.key : undefined
  useEffect(() => {
    if (!starting) return
    if (!props.region.newTab("side")) props.region.openNewTab("side")
  }, [starting, props.region, props.view.key])

  // The split pane shows while it holds tabs; when the side pane has none, New tabs included, the split pane takes the
  // whole height.
  const panes = (() => {
    const split = props.region.pane("split").keys.length > 0
    if (!split) return ["side"] as const
    if (props.region.pane("side").keys.length === 0 && props.region.newTabs("side").length === 0)
      return ["split"] as const
    return ["side", "split"] as const
  })()
  const columnStore = useStoreOnce(() => createStore({ height: 0 }))
  const setColumn = createSetStore(columnStore)
  const column = liveStore(columnStore)
  const root = useRef<HTMLElement | null>(null)
  const stack = useRef<HTMLDivElement | null>(null)
  useResizeObserver(() => [stack.current], () => {
    setColumn({ height: stack.current?.getBoundingClientRect().height ?? 0 })
  })

  // The window bar's third segment takes the panel's width, so the workspace segment ends where the workspace does
  // instead of running under the panel. Written on that element alone: an inherited custom property on the shell root
  // would restyle the whole window on every frame of a resize. A full panel covers the workspace bar, so it reserves
  // no segment.
  const titlebarPanel = () => document.querySelector<HTMLElement>('[data-slot="replica-titlebar-panel"]')
  useResizeObserver(() => [root.current], () => {
    const bar = titlebarPanel()
    if (bar) bar.style.flexBasis = `${props.full ? 0 : Math.round(root.current?.getBoundingClientRect().width ?? 0)}px`
  })
  // A closed region is skipped by content-visibility, so the observer stops reporting it and the segment would keep the
  // last open width. Hand it back explicitly once the region is out of the row.
  useEffect(() => {
    if (tabsVisible) return
    titlebarPanel()?.style.setProperty("flex-basis", "0px")
  }, [tabsVisible])
  useEffect(() => {
    return () => {
      titlebarPanel()?.style.removeProperty("flex-basis")
    }
  }, [])
  const lowerHeight = Math.round(column.height * (1 - view.split.ratio))
  guardClosingFocus({
    root: () => root.current ?? undefined,
    closing: () => !tabsOpen && tabsVisible,
    target: () => document.querySelector<HTMLElement>('[data-slot="session-review-toggle"]') ?? undefined,
  })
  return (
    isDesktop &&
    !!params.id && (
      <aside
        ref={root}
        id="review-panel"
        tabIndex={-1}
        aria-label={language.t("session.panel.reviewAndFiles")}
        aria-hidden={!tabsOpen}
        data-focused={props.region.focus.focused() || undefined}
        className={clsx("relative h-full shrink-0 min-w-0 flex overflow-hidden bg-v2-background-bg-base outline-none", {
          // While the panel travels, its content is laid out at the width it will land at, wider than the panel's
          // current box. Anchoring that overflow to the left keeps the header's right end, where the actions sit,
          // against the panel's own right edge instead of being clipped by it.
          "justify-end": panelsMoving(),
          "flex-1": tabsVisible,
          "rounded-[var(--shell-panel-radius,10px)] shadow-[var(--v2-elevation-raised)]": !props.full,
        })}
        style={{
          width: panelWidth,
        }}
      >
        {/* Takes the pointer while the panel closes. Inherited pointer-events or inert would restyle every element in
            the panel when they flip; once closed, the screen skips the region with content-visibility instead. */}
        <div
          className={clsx("absolute inset-0 z-50", {
            hidden: tabsOpen || !tabsVisible,
          })}
        />
        {contentMounted && (
          <div
            data-slot="session-review-content"
            className="h-full flex shrink-0 contain-strict"
            // At rest the contents fill the panel's own box. While the panel travels, the hold carries the width it
            // lands at, which is that same box: the head keeps its place instead of shifting when the flight ends.
            style={{
              width: "var(--panel-hold-width, 100%)",
            }}
          >
            <div
              ref={stack}
              className="relative min-w-0 h-full flex-1 flex flex-col overflow-hidden bg-v2-background-bg-base"
            >
              {panes.map((pane, index) => (
                <div
                  data-slot="session-side-pane"
                  data-pane={pane}
                  className={clsx("relative min-h-0 min-w-0 bg-v2-background-bg-base", {
                    "flex-1": panes.length === 1 || index === 0,
                    "shrink-0 border-t border-v2-border-border-base": index > 0,
                  })}
                  style={
                    index > 0
                      ? {
                          height: `${lowerHeight}px`,
                        }
                      : undefined
                  }
                >
                  {index > 0 && (
                    <div onPointerDown={() => props.size.start()}>
                      <ResizeHandle
                        direction="vertical"
                        edge="start"
                        size={lowerHeight}
                        min={PANE_HEIGHT_MIN}
                        max={Math.max(PANE_HEIGHT_MIN, column.height - PANE_HEIGHT_MIN)}
                        onResize={(height) => {
                          props.size.touch()
                          if (column.height > 0) view.split.resize(1 - height / column.height)
                        }}
                        onDraggingChange={setPanelResizing}
                      />
                    </div>
                  )}
                  <PaneTabs
                    pane={props.region.pane(pane)}
                    region={props.region}
                    view={props.view}
                    screen={props.screen}
                    sidebar={props.sidebar}
                    shown={tabsOpen}
                    present={tabsVisible}
                    animate={() => !props.size.active()}
                    placeholder={index === 0}
                    actions={index === 0}
                    drag={props.drag}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>
    )
  )
}

/** One pane: its tab strip with the "+" menu, the new tab view, and the tab it shows. */
/**
 * Radix anchors a dropdown on a real element; a tab's context menu opens at the pointer instead. The point is handed
 * over as a zero-size virtual element, which is what Radix measures for placement.
 */
function tabMenuAnchor(menu: { x: number; y: number }) {
  const virtualRef = {
    current: {
      getBoundingClientRect: () => ({
        x: menu.x,
        y: menu.y,
        top: menu.y,
        left: menu.x,
        right: menu.x,
        bottom: menu.y,
        width: 0,
        height: 0,
      }),
    },
  }
  return { virtualRef } as { virtualRef: typeof virtualRef }
}

export function PaneTabs(props: {
  pane: RegionPane
  region: Region
  view: MountedSession
  screen: SessionScreen
  sidebar: PanelSidebar
  /** The pane is on screen. */
  shown: boolean
  /** The pane stays rendered, e.g. while it animates closed. */
  present: boolean
  animate: Accessor<boolean>
  drag: PaneDrag
  /** Shows the empty state while the pane selects nothing. */
  placeholder?: boolean
  /** The side pane: it renders the review toggle's leading slot and the plugins' strip actions. */
  actions?: boolean
  /** Controls after the strip, e.g. the bottom pane's hide button. */
  end?: ReactNode
}) {
  const language = useLanguage()
  const { tabs } = useSessionLayout()
  const menu = createSessionPanelMenuEntries()
  const primary = menu().find((entry) => entry.item.primary)?.item
  const launchers = menu().filter((entry) => !entry.item.primary && !entry.item.opened)

  // The next tab this pane's "+" menu opens lands in this pane.
  const target = () => tabs.target(props.pane.id)
  const closed = {
    get entries() {
      return props.region.recent
    },
    onReopen: (key: string) => {
      target()
      props.region.reopen(key)
    },
  }
  const modifier = closedTabsModifier()

  // The tab a right click opened the tab menu on, and where. One menu serves the strip: a menu around each trigger
  // would register the tab in the menu's item collection instead of the strip's.
  const tabMenuStore = useStoreOnce(() => createStore({
    open: false,
    key: "",
    x: 0,
    y: 0,
  }))
  const tabMenu = liveStore(tabMenuStore)
  const setTabMenu = createSetStore(tabMenuStore)
  const closable = props.pane.keys.filter((key) => {
    const tab = props.region.entry(key)?.tab
    return !!tab && !tab.pinned && tab.closable !== false
  })

  // Without a new tab item, "+" opens a host-owned new tab view listing the launchers, as ⌘T does inside the region.
  const current = props.region.shownNewTab(props.pane.id)
  const add = () => props.region.openNewTab(props.pane.id)
  let selectionEvent: Event | undefined
  const strip = useRef<HTMLDivElement | null>(null)
  const stripRef = (element: HTMLDivElement | null) => {
    strip.current = element
  }
  // The strip remembers the event that selected a tab, so a close can tell a click from a keyboard action.
  useEffect(() => {
    const element = strip.current
    if (!element) return
    const remember = (event: Event) => {
      selectionEvent = event
    }
    element.addEventListener("pointerdown", remember, { capture: true })
    element.addEventListener("click", remember, { capture: true })
    element.addEventListener("keydown", remember, { capture: true })
    const scroll = createTabStripScroll({ el: element, lead: props.pane.lead })
    return () => {
      element.removeEventListener("pointerdown", remember, { capture: true })
      element.removeEventListener("click", remember, { capture: true })
      element.removeEventListener("keydown", remember, { capture: true })
      scroll()
    }
  }, [props.pane.lead])
  return (
    <Tabs
      data-pane-content={props.pane.id}
      value={current?.id ?? props.pane.active ?? "empty"}
      onValueChange={(value: string) => {
        // Kobalte selects the first tab while triggers register, including while the "+" click is still dispatching.
        // Only input on a tab selects one; the region owns fallback selection.
        if (
          !selectionEvent ||
          selectionEvent.eventPhase === Event.NONE ||
          !(selectionEvent.target instanceof Element) ||
          !selectionEvent.target.closest('[role="tab"]')
        )
          return
        if (props.region.newTabs(props.pane.id).some((entry) => entry.id === value))
          return props.region.selectNewTab(props.pane.id, value)
        props.region.select(value)
      }}
    >
      <div className="session-review-v2-tabs-bar sticky top-0 shrink-0 flex items-center">
        {/* The review toggle's own leading slot, with a rule marking where it ends and the tabs begin. */}
        {props.actions && props.present && (
          <div
            data-slot="session-panel-lead"
            className="h-[var(--tabs-bar-height)] shrink-0 flex items-center gap-2 ps-2"
          >
            <ReviewToggle />
            <div className="h-4 w-px shrink-0 bg-v2-border-border-base" aria-hidden />
          </div>
        )}
        <Tabs.List
          data-pane-strip={props.pane.id}
          ref={stripRef}
          onContextMenu={(event: React.MouseEvent<HTMLDivElement>) => {
            const key =
              event.target instanceof Element
                ? event.target.closest<HTMLElement>("[data-pane-tab]")?.dataset.paneTab
                : undefined

            // A label's own context menu, such as a terminal's, handles the click first.
            if (!key || event.defaultPrevented) return
            event.preventDefault()
            setTabMenu({
              open: true,
              key,
              x: event.clientX,
              y: event.clientY,
            })
          }}
        >
          {props.pane.keys.map((key) => {
            const entry = props.region.entry(key)
            if (!entry) return null
            return (
              <PanelTrigger
                key={key}
                value={key}
                plugin={entry.plugin}
                tab={entry.tab}
                session={props.view}
                active={props.pane.active === key}
                preview={tabs.preview === key}
                dragging={props.drag.dragging === key}
                onDragStart={(event) => props.drag.start(event, key, entry.tab.title)}
                onClose={props.region.close}
                onPromote={(value) => void tabs.open(value)}
              />
            )
          })}
          {props.region.newTabs(props.pane.id).map((entry) => (
            <Tabs.Trigger
              value={entry.id}
              className="group"
              onMiddleClick={() => props.region.dismissNewTab(entry.id)}
              closeButton={
                <IconButton
                  size="small"
                  variant="ghost-muted"
                  onPointerDown={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                  }}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    props.region.dismissNewTab(entry.id)
                  }}
                  icon={<Icon name="xmark-small" />}
                  aria-label={language.t("common.closeTab")}
                />
              }
              hideCloseButton
            >
              <span>{language.t("session.tab.new")}</span>
            </Tabs.Trigger>
          ))}
          <div className="h-full shrink-0 sticky end-0 z-10 flex items-center justify-center bg-v2-background-bg-base">
            {(() => {
              const only = launchers.length === 0 && menu().length === 1 ? menu()[0]?.item : undefined
              const chosen = primary ?? only
              if (!chosen) return null
              return <AddButton item={chosen} onChoose={target} />
            })()}
            {(primary ?? (launchers.length === 0 && menu().length === 1 ? menu()[0]?.item : undefined)) ? null : launchers.length > 0 ? (
              modifier ? (
                <NewTabButton modifier={modifier} entries={closed.entries} onReopen={closed.onReopen} onNewTab={add} />
              ) : (
                <Tooltip value={language.t("session.tab.add")} placement="bottom" className="flex items-center">
                  <IconButton
                    icon={<Icon name="plus" />}
                    variant="ghost-muted"
                    size="large"
                    onClick={add}
                    aria-label={language.t("session.tab.add")}
                  />
                </Tooltip>
              )
            ) : (
              menu().length > 1 && <AddMenu items={menu()} onChoose={target} />
            )}
          </div>
        </Tabs.List>
        <Menu
          open={tabMenu.open}
          onOpenChange={(open) => setTabMenu("open", open)}
          modal={false}
          placement="bottom-start"
          gutter={0}
        >
          {createPortal(
            <Menu.Content {...tabMenuAnchor(tabMenu)}>
              <Menu.Item disabled={!closable.includes(tabMenu.key)} onSelect={() => props.region.close(tabMenu.key)}>
                {language.t("common.closeTab")}
              </Menu.Item>
              <Menu.Item
                disabled={!closable.some((key) => key !== tabMenu.key)}
                onSelect={() => {
                  const keep = tabMenu.key
                  closable.forEach((key) => key !== keep && props.region.close(key))
                }}
              >
                {language.t("session.tab.closeOthers")}
              </Menu.Item>
            </Menu.Content>,
            document.body,
          )}
        </Menu>
        <div
          data-slot="session-side-panel-actions"
          className="session-review-v2-open-in-app-slot h-[var(--tabs-bar-height)] shrink-0 flex items-center gap-2 pe-[var(--session-header-inset-end,12px)]"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          {props.actions && (
            <PluginSlot
              at="session.panel.end"
              input={{
                get session() {
                  return props.view
                },
                get screen() {
                  return props.screen
                },
              }}
            />
          )}
          {props.end}
          <ReplicaTitlebarActions placement="panel" />
        </div>
      </div>

      {current && (
        <Tabs.Content value={current.id} className="flex flex-col h-full overflow-hidden contain-strict">
          <Launchers items={launchers} onChoose={target} closed={closed} />
        </Tabs.Content>
      )}
      {props.placeholder && !current && props.pane.active === undefined && (
        <Tabs.Content value="empty" className="flex flex-col h-full overflow-hidden contain-strict">
          {/* After + runs a primary item, its tab owns the empty pane until it arrives. The launchers list only in a
              New tab, not in a pane with no tabs. */}
          {!primary && (
            <div className="relative pt-2 flex-1 min-h-0 overflow-hidden">
              <div className="h-full px-6 pb-42 -mt-4 flex flex-col items-center justify-center text-center gap-6">
                <ChanghongLogo className="w-32 opacity-10" />
                <div className="text-14-regular text-text-weak max-w-56">
                  {language.t("session.files.selectToOpen")}
                </div>
              </div>
            </div>
          )}
        </Tabs.Content>
      )}
      {/* Kept mounted under the new tab view, so terminals and editors keep their state. */}
      <div
        className={clsx("contents", {
          hidden: !!current,
        })}
        inert={!!current || undefined}
      >
        <RegionContent
          pane={props.pane}
          view={props.view}
          screen={props.screen}
          frame={{
            shown: () => props.shown && !current,
            present: () => props.present,
            placement: () => "side",
            reserve: () => false,
            animate: props.animate,
            sidebar: props.sidebar,
          }}
        />
      </div>
    </Tabs>
  )
}
function AddButton(props: { item: SessionPanelMenuItem; onChoose: () => void }): JSX.Element {
  const command = useCommand()
  const keybind = useMemo(() => (props.item.keybind ? command.keybindParts(props.item.keybind) : []), [])
  return (
    <Tooltip
      value={
        <>
          {props.item.title}
          {keybind.length > 0 && <Keybind keys={keybind} variant="neutral" />}
        </>
      }
      placement="bottom"
      className="flex items-center"
    >
      <IconButton
        icon={<Icon name="plus" />}
        variant="ghost-muted"
        size="large"
        onClick={() => {
          props.onChoose()
          props.item.run()
        }}
        aria-label={props.item.title}
      />
    </Tooltip>
  )
}
function AddMenu(props: { items: readonly SessionPanelMenuEntry[]; onChoose: () => void }): JSX.Element {
  const language = useLanguage()
  const command = useCommand()
  const keys = useMemo(() => props.items.map((entry) => entry.key), [])
  const byKey = useMemo(() => new Map(props.items.map((entry) => [entry.key, entry.item])), [])
  // A chosen item runs once the closing menu has returned focus to "+", and the tab strip has passed it on to the
  // selected tab. Releasing that focus first lets the item move it where its tab needs it, e.g. into a new terminal,
  // without the strip taking it back for the tab it remembers.
  let chosen: SessionPanelMenuItem | undefined
  return (
    <Tooltip value={language.t("session.tab.add")} placement="bottom" className="flex items-center">
      <Menu appearance="standard" modal={false} placement="bottom-start" gutter={4}>
        <Menu.Trigger
          as={IconButton}
          icon={<Icon name="plus" />}
          variant="ghost-muted"
          size="large"
          aria-label={language.t("session.tab.add")}
          // The tablist redirects focus entering it to the selected
          // tab, which counts as focus-outside and closes the menu.
          onPointerDown={(event: React.PointerEvent<HTMLButtonElement>) => event.preventDefault()}
        />
        {createPortal(
          <Menu.Content
            onCloseAutoFocus={() => {
              const item = chosen
              if (!item) return
              chosen = undefined
              setTimeout(() => {
                if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
                props.onChoose()
                item.run()
              })
            }}
          >
            {keys.map((key) => {
              const item = byKey.get(key)
              if (!item) return null
              const bind = item.keybind ? command.keybindParts(item.keybind) : []
              return (
                <Menu.Item
                  key={key}
                  className="!gap-6"
                  onSelect={() => (chosen = item)}
                  shortcut={bind.length > 0 ? <Keybind keys={bind} variant="neutral" /> : undefined}
                >
                  <div className="flex items-center gap-2">
                    {item.icon && <Icon name={item.icon} size="small" />}
                    <span>{item.title}</span>
                  </div>
                </Menu.Item>
              )
            })}
          </Menu.Content>,
          document.body,
        )}
      </Menu>
    </Tooltip>
  )
}

/** The + menu items as rows, then the session's recently closed tabs, in the new tab view. */
function Launchers(props: {
  items: readonly SessionPanelMenuEntry[]
  onChoose: () => void
  closed: {
    entries: readonly ClosedSideTab[]
    onReopen: (key: string) => void
  }
}): JSX.Element {
  const keys = useMemo(() => props.items.map((entry) => entry.key), [])
  const byKey = useMemo(() => new Map(props.items.map((entry) => [entry.key, entry.item])), [])
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-6">
      <div className="mx-auto flex max-w-[560px] flex-col gap-3 pt-12 pb-10">
        {keys.map((key) => {
          const item = byKey.get(key)
          return item ? <LauncherRow key={key} item={item} onChoose={props.onChoose} /> : null
        })}
        <ClosedTabsSection entries={props.closed.entries} onReopen={props.closed.onReopen} />
      </div>
    </div>
  )
}
function LauncherRow(props: { item: SessionPanelMenuItem; onChoose: () => void }): JSX.Element {
  const command = useCommand()
  const keybind = useMemo(() => (props.item.keybind ? command.keybindParts(props.item.keybind) : []), [])
  return (
    <button
      type="button"
      className="flex h-[41px] w-full items-center justify-between gap-4 rounded-[8px] border-[0.5px] border-v2-border-border-base bg-v2-background-bg-layer-01 px-3.5 text-start hover:bg-v2-background-bg-layer-02"
      // The new tab view stays until the tab the item opens selects itself, so nothing shows in between.
      onClick={() => {
        props.onChoose()
        props.item.run()
      }}
    >
      <span className="flex min-w-0 items-center gap-2 text-[15px] font-[400] leading-[var(--line-height-compact)] tracking-[-0.04px]">
        {props.item.icon && <Icon name={props.item.icon} size="small" className="text-v2-icon-icon-muted" />}
        <span className="shrink-0 text-v2-text-text-base">{props.item.title}</span>
        {props.item.description && <span className="truncate text-v2-text-text-muted">{props.item.description}</span>}
      </span>
      {keybind.length > 0 && <Keybind keys={keybind} variant="neutral" />}
    </button>
  )
}
