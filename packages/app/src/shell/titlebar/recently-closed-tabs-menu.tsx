/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { useRef, ReactNode } from "react"
import { useElementCallback } from "@aicraft/ui/react"
import { createStore } from "@aicraft/ui/state"
import { useStoreOnce, useStoreValue } from "@aicraft/ui/state/react"
import { createSetStore } from "@/runtime/persistence/set-store"
import { useQueries } from "@tanstack/react-query"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Keybind } from "@aicraft/ui/keybind"
import { Menu } from "@aicraft/ui/menu"
import { MenuScroll } from "@aicraft/ui/menu-scroll"
import { TextInput } from "@aicraft/ui/text-input"
import { Tooltip } from "@aicraft/ui/tooltip"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal, useServerCtx } from "@/runtime/server/runtime"
import { SessionTabAvatarView } from "@/shell/layout/session-tab-avatar"
import { compareSessionTime } from "@/shell/layout/helpers"
import { mergeHomeSessionIndex } from "@/home/sessions/index"
import { homeSessionsQuery } from "@/home/sessions/queries"
import { listClosedTabs, type ClosedTab } from "@/shell/tabs/closed"
import { sessionIDHasOpenTab, useTabs } from "@/shell/tabs/tabs"
import { sessionTabTitle } from "./tab-title"
import "./recently-closed-tabs-menu.css"

export function RecentlyClosedTabsMenu(props: {
  onNewTab: () => void
  tooltip?: ReactNode
  vertical?: boolean
  keybind?: string[]
}) {
  const language = useLanguage()
  const tabs = useTabs()
  const global = useGlobal()

  const stateStore = useStoreOnce(() =>
    createStore({
      query: "",
      open: false,
    }),
  )

  // Subscribed, not read: the menu body renders `state.open` and `state.query`, and `liveStore` returns the value
  // without subscribing, so opening the menu or typing in its search repainted nothing.
  const state = useStoreValue(stateStore)
  const setState = createSetStore(stateStore)
  const search = useRef<HTMLInputElement | null>(null)

  const recent = (() => {
    const query = state.query.trim().toLocaleLowerCase()

    return listClosedTabs(tabs.closed, tabs.store)
      .filter((entry) => entry.info?.prompted === true)
      .filter((entry) => {
        if (!query) return true
        const title = global.serverCtx(entry.tab.server)?.data.session.get(entry.tab.sessionId)?.title

        return sessionTabTitle(title ?? entry.info?.title, language.t("session.tab.session"))
          .toLocaleLowerCase()
          .includes(query)
      })
      .slice(0, 10)
  })()

  const servers = global.servers.list()

  const sessions = useQueries({
    queries: servers.map((conn) => {
      const ctx = global.serverCtx(ServerConnection.key(conn))

      return {
        ...homeSessionsQuery(conn, ctx),
        enabled: state.open && recent.length < 10 && ctx?.sdk.connection.status() === "connected",
      }
    }),
  })

  // Derived every render: it folds the react-query pages (`sessions`), the live session store and the tab store,
  // none of which the old `[recent, servers]` dependencies covered, so loaded pages never reached the list.
  const other = (() => {
    if (!state.open || recent.length === 10) return []
    const query = state.query.trim().toLocaleLowerCase()

    return servers
      .flatMap((conn, index) => {
        const server = ServerConnection.key(conn)
        const ctx = global.serverCtx(server)

        if (!ctx) return []

        return ctx.data.session
          .apply(mergeHomeSessionIndex(sessions[index]?.data ?? [], ctx.data.session.list()))
          .filter((session) => !sessionIDHasOpenTab(tabs.store, server, session.id))
          .filter(
            (session) => !recent.some((entry) => entry.tab.server === server && entry.tab.sessionId === session.id),
          )
          .filter((session) =>
            sessionTabTitle(session.title, language.t("session.tab.session")).toLocaleLowerCase().includes(query),
          )
          .map((session) => ({
            server,
            session,
          }))
      })
      .sort((a, b) => compareSessionTime(a.session, b.session))
      .slice(0, 10 - recent.length)
  })()

  return (
    <Menu.Context
      modal={false}
      onOpenChange={(open) =>
        setState({
          open,
          query: "",
        })
      }
    >
      {props.vertical ? (
        <Menu.Context.Trigger
          as="button"
          type="button"
          data-titlebar-tab-action
          data-action="vertical-tabs-new-session"
          className="group flex h-8 w-full shrink-0 items-center gap-2 rounded-[6px] px-2 text-[13px] leading-4 text-v2-text-text-faint hover:text-v2-text-text-base"
          onClick={props.onNewTab}
          aria-label={language.t("command.session.new")}
        >
          <Icon name="edit" className="shrink-0" />
          <span className="min-w-0 truncate">{language.t("command.session.new")}</span>
          <div className="ms-auto hidden shrink-0 group-hover:block group-focus-visible:block" aria-hidden="true">
            <Keybind keys={props.keybind ?? []} variant="neutral" dir="ltr" />
          </div>
        </Menu.Context.Trigger>
      ) : (
        <Tooltip placement="bottom" value={props.tooltip}>
          <Menu.Context.Trigger
            as={IconButton}
            type="button"
            variant="ghost-muted"
            size="large"
            className="shrink-0"
            icon={<Icon name="plus" />}
            onClick={props.onNewTab}
            aria-label={language.t("command.session.new")}
          />
        </Tooltip>
      )}
      {createPortal(
        <Menu.Context.Content
          className="max-h-[66.667dvh] w-56 max-w-56 !p-0"
          onFocusCapture={(event: React.FocusEvent<HTMLDivElement>) => {
            if (event.target !== event.currentTarget) return
            // Radix focuses the content itself when the menu opens; the search field is where typing should land.
            queueMicrotask(() => search.current?.focus())
          }}
        >
          <MenuScroll viewportClass="p-0.5">
            <div className="recently-closed-search m-1" data-empty={!state.query}>
              <TextInput
                ref={search}
                type="search"
                dir="auto"
                leadingIcon={<Icon name="magnifying-glass" size="small" />}
                showClearButton
                clearIcon="circle-xmark"
                onClearClick={() => {
                  setState("query", "")
                  search.current?.focus()
                }}
                aria-label={language.t("session.tabs.closed.search")}
                placeholder={language.t("session.tabs.closed.search")}
                spellCheck={false}
                autoComplete="off"
                value={state.query}
                onFocus={(event: React.FocusEvent<HTMLInputElement>) => event.stopPropagation()}
                onInput={(event) => setState("query", event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" || event.key === "ArrowDown" || event.key === "ArrowUp") return
                  event.stopPropagation()
                }}
              />
            </div>
            {!!recent.length && (
              <Menu.Group>
                <Menu.GroupLabel>{language.t("home.recentlyClosed")}</Menu.GroupLabel>
                {recent.map((entry) => (
                  <RecentlyClosedTabItem
                    entry={entry}
                    onSelect={() =>
                      tabs.reopenClosedTab(entry.tab, {
                        append: true,
                      })
                    }
                  />
                ))}
              </Menu.Group>
            )}
            {!!other.length && (
              <Menu.Group>
                <Menu.GroupLabel>{language.t("sidebar.project.recentSessions")}</Menu.GroupLabel>
                {other.map((item) => (
                  <RecentlyClosedTabItem
                    entry={{
                      tab: {
                        type: "session",
                        server: item.server,
                        sessionId: item.session.id,
                      },
                      info: {
                        title: item.session.title,
                        directory: item.session.location.directory,
                      },
                    }}
                    onSelect={() => {
                      global.serverCtx(item.server)?.data.session.remember(item.session)
                      tabs.select(
                        tabs.addSessionTab({
                          server: item.server,
                          sessionId: item.session.id,
                        }),
                      )
                    }}
                  />
                ))}
              </Menu.Group>
            )}
            {!recent.length && !other.length && (
              <div
                role="status"
                className="px-3 py-2 text-[13px] leading-[var(--line-height-compact)] text-v2-text-text-faint"
              >
                {language.t(state.query.trim() ? "session.search.noResults" : "session.tabs.closed.empty")}
              </div>
            )}
          </MenuScroll>
        </Menu.Context.Content>,
        document.body,
      )}
    </Menu.Context>
  )
}

function RecentlyClosedTabItem(props: { entry: Pick<ClosedTab, "tab" | "info">; onSelect: () => void }) {
  const global = useGlobal()
  const language = useLanguage()

  // Once per component: a store created in the body would be replaced on every render, resetting `truncated`.
  const stateStore = useStoreOnce(() =>
    createStore({
      truncated: false,
    }),
  )

  const state = useStoreValue(stateStore)
  const setState = createSetStore(stateStore)
  const placement = language.direction === "rtl" ? "left-start" : "right-start"

  // One observer per node, disconnected with it. An inline callback ref rebuilt it on every render and leaked the old
  // one, which also made the store write from a commit React was already running.
  const truncationRef = useElementCallback<HTMLSpanElement>(element => {
    const observer = new ResizeObserver(() =>
      setState("truncated", element.scrollWidth > element.clientWidth),
    )

    observer.observe(element)

    return () => observer.disconnect()
  })

  const serverCtx = useServerCtx(() =>
    global.servers.list().find((item) => ServerConnection.key(item) === props.entry.tab.server),
  )

  const session = serverCtx()?.data.session.get(props.entry.tab.sessionId)
  const directory = () => props.entry.info?.directory ?? session?.location.directory ?? ""

  const project = (() => {
    const value = session

    if (value) return serverCtx()?.projects.forSession(value)

    if (!directory()) return

    return (
      serverCtx()?.projects.forDirectory(directory()) ?? {
        worktree: directory(),
      }
    )
  })()

  const title = () => sessionTabTitle(session?.title ?? props.entry.info?.title, language.t("session.tab.session"))

  return (
    <Menu.Item className="max-w-56" onSelect={props.onSelect}>
      <span className="flex size-4 shrink-0 items-center justify-center">
        <SessionTabAvatarView project={project} directory={directory()} unread={false} />
      </span>
      <Tooltip
        placement={placement}
        value={<bdi dir="auto">{title()}</bdi>}
        disabled={!state.truncated}
        className="min-w-0 flex-1"
        contentClass="max-w-[min(480px,calc(100vw-32px))] break-words"
      >
        <span
          ref={truncationRef}
          dir="auto"
          className="block min-w-0 truncate text-start"
        >
          {title()}
        </span>
      </Tooltip>
    </Menu.Item>
  )
}
