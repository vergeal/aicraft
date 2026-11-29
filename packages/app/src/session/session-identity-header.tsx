/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import type { SessionInfo } from "@aicraft/client/promise"
import type { MountedSession, SessionScreen } from "@aicraft/aix/gui"
import { Icon } from "@aicraft/ui/icon"
import { Menu } from "@aicraft/ui/menu"
import { Tooltip } from "@aicraft/ui/tooltip"
import { displayName } from "@aicraft/ui/project-avatar"
import { ProjectFolder } from "@aicraft/ui/project-folder"
import { useNavigate } from "react-router"
import { ComponentProps, JSX, createContext, useContext, useMemo } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { createStore } from "@aicraft/ui/react"
import { PluginSlot } from "@/runtime/plugin/render"
import { containsDirectory, getFilename } from "@aicraft/util/path"
import { useServer, useServerOptional } from "@/runtime/server/current"
import type { ServerCtx } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { ServerLabel } from "@/servers/registry/label"
import { fileManagerApp } from "@/home/projects/file-manager"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { errorMessage } from "@/shell/layout/helpers"
import { useLayout, type LocalProject } from "@/shell/state/layout"
import { tabKey, useTabs } from "@/shell/tabs/tabs"
import { useSettingsSurface } from "@/settings/surface"
import { pathKey } from "@/workspaces/path-key"
import { isProjectDirectory, workspaceSelectionDirectories } from "@/workspaces/paths"
import { sessionHref } from "@/shell/routes/session"
import { showToast } from "@/shell/notifications/toast"
import { sessionTitle } from "./title"
import { SessionHeaderSeparator } from "./header/separator"
import { createSessionHeaderFit } from "./header/fit"
import { SessionWorkingIndicator } from "./header/session-working-indicator"
import { CollapsedSidebarToggleSpace } from "@/shell/sidebar-toggle"
const SessionHeaderCollapse = createContext<() => number>(() => 0)
export function SessionTitleHeader(props: ParentProps) {
  return (
    <>
      {/* The bottom inset reserves room for the fade without covering rows stuck below the bar. */}
      <div data-session-title className="pointer-events-none sticky top-0 z-30 w-full pb-4">
        <div
          className="pointer-events-auto flex items-center border-b border-v2-border-border-muted pe-3 ps-2.5"
          style={{
            background: "var(--color-main, var(--v2-background-bg-base))",
          }}
        >
          <CollapsedSidebarToggleSpace />
          <div className="min-w-0 flex-1">{props.children}</div>
        </div>
      </div>
      {/* Stuck timeline headers stack above this fade, so it only fades content scrolling under the bar. */}
      <div
        aria-hidden="true"
        className="session-header-fade pointer-events-none sticky z-[5] -mt-4 h-4 w-full"
        style={{
          background: "linear-gradient(to bottom, var(--color-main, var(--v2-background-bg-base)), transparent)",
        }}
      />
    </>
  )
}
export function SessionHeaderLayout(
  props: ParentProps<{
    title: string | undefined
    location: JSX.Element
    /** Receives the fit: `compact` while the title needs the room the actions' details take. */
    actions?: (fit: { readonly compact: boolean }) => JSX.Element
  }>,
) {
  const fit = createSessionHeaderFit()
  return (
    <SessionHeaderCollapse.Provider value={() => fit.collapse}>
      <div ref={fit.ref} className="session-header-layout" data-location-collapse={fit.collapse}>
        <div className="session-header-location">{props.location}</div>
        <div className="session-header-title">
          <span className="session-header-title-measure" aria-hidden="true">
            <span>{props.title}</span>
          </span>
          {props.children}
        </div>
        {props.actions && <div className="session-header-actions">{props.actions(fit)}</div>}
      </div>
    </SessionHeaderCollapse.Provider>
  )
}

/**
 * Where the session runs: the project and its worktree. Opens a card with the server, the full path and the location's
 * actions.
 */
export function SessionLocation(props: {
  project?: Omit<LocalProject, "expanded">
  directory?: string
  /** Child sessions show only the project; their lineage follows. */
  compact?: boolean
  /** Adds the separator before the title or lineage that follows. */
  trailing?: boolean
  /** Available after the owning session screen mounts; loading headers show location details only. */
  context?: {
    session: MountedSession
    screen: SessionScreen
  }
  /**
   * Shows the branch as its own crumb when no worktree names the location. The window titlebar reuses this bar
   * above the routes, where no `ServerProvider` exists, so it injects the server instead.
   */
  branchInline?: boolean
  server?: {
    conn: ServerConnection.Any
    key: ServerConnection.Key
    ctx: ServerCtx
  }
}) {
  const injected = useServerOptional()
  const server = () => {
    const value = props.server ?? injected
    if (!value) throw new Error("SessionLocation requires a server prop outside a ServerProvider")
    return value
  }
  const servers = useServers()
  const language = useLanguage()
  const platform = usePlatform()
  const layout = useLayout()
  const settingsSurface = useSettingsSurface()
  const navigate = useNavigate()
  const collapse = useContext(SessionHeaderCollapse)
  const [store, setStore] = createStore({
    open: false,
  })
  const projectName = useMemo(
    () =>
      displayName(
        props.project ?? {
          worktree: props.directory ?? "",
        },
      ),
    [],
  )
  const worktree = useMemo(() => {
    const directory = props.directory
    if (!props.project || !directory) return
    // Git worktrees are workspaces too, so a session running in one names it next to the project.
    const root = workspaceSelectionDirectories(props.project, []).find((item) => containsDirectory(item, directory))
    return root ? getFilename(root) : undefined
  }, [])
  const git = () => !!props.project?.vcs
  const label = useMemo(() => [projectName, worktree].filter(Boolean).join(" / "), [projectName, worktree])
  const branch = () =>
    props.directory
      ? server().ctx.data.location.vcs.info({
          directory: props.directory,
        })?.branch.current
      : undefined
  const baseBranch = () =>
    props.project
      ? server().ctx.data.location.vcs.info({
          directory: props.project.worktree,
        })?.branch.current
      : undefined

  // Revealing a path only makes sense on the machine the app runs on.
  const canReveal = () =>
    platform.platform === "desktop" && !!platform.revealPath && servers.current(server().conn) && !!props.directory
  const onOpenChange = (open: boolean) => {
    setStore("open", open)
    if (!open || !props.directory || !git()) return
    void server()
      .ctx.data.location.vcs.sync({
        directory: props.directory,
      })
      .catch(() => undefined)
    if (props.project && props.project.worktree !== props.directory)
      void server()
        .ctx.data.location.vcs.sync({
          directory: props.project.worktree,
        })
        .catch(() => undefined)
  }
  const copyText = async (text: string) => {
    try {
      await (platform.writeClipboardText?.(text) ?? navigator.clipboard.writeText(text))
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("common.copied"),
        description: text,
      })
    } catch (cause) {
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: errorMessage(cause, language.t("common.requestFailed")),
      })
    }
  }
  const reveal = () => {
    const directory = props.directory
    if (!canReveal() || !platform.revealPath || !directory) return
    void platform.revealPath(directory).catch((cause: unknown) =>
      showToast({
        title: language.t("common.requestFailed"),
        description: errorMessage(cause, language.t("common.requestFailed")),
      }),
    )
  }
  const openProject = () => {
    const project = props.project
    if (!project) return
    server().ctx.projects.touch(project.worktree)
    layout.home.setSelection({
      server: server().key,
      directory: project.worktree,
    })
    navigate("/")
  }
  const openProjectSettings = () => {
    const project = props.project
    if (!project) return
    settingsSurface.openProject({
      server: ServerConnection.key(server().conn),
      project: project.worktree,
    })
  }
  const workspace = () => (
    <SessionLocationDetail icon={worktree ? "outline-worktree" : "monitor"}>
      {worktree ?? language.t("session.new.workspace.local")}
    </SessionLocationDetail>
  )
  return (
    <>
      {/* The shift lines the card's icons and labels up with the trigger's: 2px card + 8px row padding vs the trigger's 6px. */}
      <Menu placement="bottom-start" gutter={4} shift={-4} modal={false} onOpenChange={onOpenChange}>
        <Tooltip
          placement="bottom"
          value={<bdi dir="auto">{label}</bdi>}
          className="session-location-tooltip flex min-w-0 max-w-full"
          forceOpen={collapse() === 0 ? false : undefined}
        >
          <Menu.Trigger
            data-slot="session-location-trigger"
            aria-label={label}
            className="relative flex h-7 min-w-0 max-w-full shrink items-center gap-2 overflow-hidden rounded-full px-1.5 text-start text-[15px] font-normal leading-[var(--line-height-compact)] tracking-[-0.04px] text-v2-text-text-muted transition-colors hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:bg-v2-overlay-simple-overlay-hover focus-visible:text-v2-text-text-base focus-visible:outline-none data-[expanded]:bg-v2-overlay-simple-overlay-hover data-[expanded]:text-v2-text-text-base"
          >
            <ProjectFolder className="shrink-0" aria-hidden="true" />
            <bdi dir="auto" data-slot="session-location-project" className="session-location-label min-w-0 truncate">
              {projectName}
            </bdi>
            {!props.compact && worktree && (
              <>
                <SessionHeaderSeparator gap={0} before={0} after={0} />
                <Icon
                  name="outline-worktree"
                  className="session-location-worktree-icon shrink-0 text-v2-icon-icon-muted"
                />
                <bdi
                  dir="auto"
                  data-slot="session-location-worktree"
                  className="session-location-label min-w-0 truncate"
                >
                  {!props.compact && worktree}
                </bdi>
              </>
            )}
            {props.branchInline && !props.compact && !worktree && branch() && (
              <>
                <SessionHeaderSeparator gap={0} before={0} after={0} />
                <Icon name="branch" className="shrink-0 text-v2-icon-icon-muted" />
                <bdi dir="auto" data-slot="session-location-branch" className="session-location-label min-w-0 truncate">
                  {props.branchInline && !props.compact && !worktree && branch()}
                </bdi>
              </>
            )}
          </Menu.Trigger>
        </Tooltip>
        {createPortal(
          <Menu.Content
            data-slot="session-location-card"
            className="w-[320px] max-w-[calc(100vw-16px)]"
            aria-label={projectName}
          >
            <Menu.Item className="min-w-0" disabled={!props.project} onSelect={openProject}>
              <ProjectFolder className="shrink-0" aria-hidden="true" />
              <bdi dir="auto" className="min-w-0 truncate">
                {projectName}
              </bdi>
            </Menu.Item>
            {(worktree || git()) &&
              (props.context ? (
                <PluginSlot
                  at="session.location.workspace"
                  fallback={workspace()}
                  input={{
                    get session() {
                      return props.context.session
                    },
                    get screen() {
                      return props.context.screen
                    },
                    get shown() {
                      return store.open
                    },
                    get label() {
                      return worktree ?? language.t("session.new.workspace.local")
                    },
                    get icon() {
                      return worktree ? "outline-worktree" : "monitor"
                    },
                  }}
                />
              ) : (
                workspace()
              ))}
            {git() &&
              (branch() ? (
                <Menu.Sub gutter={4} overflowPadding={16} overlap>
                  <Menu.SubTrigger className="[&_[data-slot=menu-v2-item-chevron]]:text-v2-icon-icon-muted">
                    <Icon name="branch" className="shrink-0 text-v2-icon-icon-muted" />
                    <bdi dir="auto" className="min-w-0 truncate">
                      {branch()}
                    </bdi>
                  </Menu.SubTrigger>
                  {createPortal(
                    <Menu.SubContent className="w-max min-w-[172px] max-w-[calc(100vw-32px)]" aria-label={branch()}>
                      <Menu.Item onSelect={() => void copyText(branch())}>
                        <Icon name="outline-copy" className="text-v2-icon-icon-muted" />
                        {language.t("session.location.copyBranch")}
                      </Menu.Item>
                      {props.context && (
                        <PluginSlot
                          at="session.location.branch.menu"
                          input={{
                            get session() {
                              return props.context.session
                            },
                            get screen() {
                              return props.context.screen
                            },
                            get shown() {
                              return store.open
                            },
                          }}
                        />
                      )}
                    </Menu.SubContent>,
                    document.body,
                  )}
                </Menu.Sub>
              ) : (
                <SessionLocationDetail icon="branch">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0 whitespace-nowrap">{language.t("session.location.noBranch")}</span>
                    {baseBranch() && (
                      <>
                        <span className="text-v2-text-text-muted">·</span>
                        <span className="truncate text-v2-text-text-faint">
                          {language.t("session.summary.basedOn", {
                            branch: baseBranch(),
                          })}
                        </span>
                      </>
                    )}
                  </span>
                </SessionLocationDetail>
              ))}
            {props.context && (
              <PluginSlot
                at="session.location.menu"
                input={{
                  get session() {
                    return props.context.session
                  },
                  get screen() {
                    return props.context.screen
                  },
                  get shown() {
                    return store.open
                  },
                }}
              />
            )}
            <Menu.Separator />
            {/* The only server, on this computer, needs no name. */}
            {(servers.list.length > 1 || !servers.current(server().conn)) && (
              <SessionLocationDetail icon="server">
                <ServerLabel server={server().conn} hint />
              </SessionLocationDetail>
            )}
            {props.directory && (
              <Menu.Sub gutter={4} overflowPadding={16} overlap>
                <Menu.SubTrigger
                  data-slot="session-location-path"
                  className="[&_[data-slot=menu-v2-item-chevron]]:text-v2-icon-icon-muted"
                  // The split spans are flex items, which the accessible name would join with a space.
                  aria-label={props.directory}
                >
                  <Icon name="folder" className="shrink-0 text-v2-icon-icon-muted" />
                  {/* Truncates in the middle: the parent folders shrink, the last folder stays whole. */}
                  <bdi
                    dir="ltr"
                    className="flex min-w-0 select-text whitespace-nowrap text-[13px] leading-4 text-v2-text-text-muted"
                  >
                    <span className="min-w-0 truncate">{props.directory.slice(0, lastSeparator(props.directory))}</span>
                    <span className="max-w-full shrink-0 truncate">
                      {props.directory.slice(lastSeparator(props.directory))}
                    </span>
                  </bdi>
                </Menu.SubTrigger>
                {createPortal(
                  <Menu.SubContent className="w-max max-w-[calc(100vw-32px)]" aria-label={props.directory}>
                    <Menu.Item onSelect={() => void copyText(props.directory)}>
                      <Icon name="outline-copy" className="text-v2-icon-icon-muted" />
                      {language.t("session.location.copyPath")}
                    </Menu.Item>
                    {canReveal() && (
                      <Menu.Item onSelect={reveal}>
                        <Icon name="outline-arrow-up-right" className="text-v2-icon-icon-muted" />
                        {language.t(fileManagerApp(platform.os ?? "unknown").actionLabel)}
                      </Menu.Item>
                    )}
                    {props.context && (
                      <PluginSlot
                        at="session.location.path.menu"
                        input={{
                          get session() {
                            return props.context.session
                          },
                          get screen() {
                            return props.context.screen
                          },
                          get shown() {
                            return store.open
                          },
                        }}
                      />
                    )}
                  </Menu.SubContent>,
                  document.body,
                )}
              </Menu.Sub>
            )}
            <Menu.Separator />
            <Menu.Item disabled={!props.project} onSelect={openProjectSettings}>
              <Icon name="settings-gear" className="text-v2-icon-icon-muted" />
              {language.t("project.settings.title")}
            </Menu.Item>
          </Menu.Content>,
          document.body,
        )}
      </Menu>
      {props.trailing && <SessionHeaderSeparator gap={8} before={6} after={4} />}
    </>
  )
}
function SessionLocationDetail(
  props: ParentProps<{
    icon: ComponentProps<typeof Icon>["name"]
  }>,
) {
  return (
    <div className="flex h-7 min-w-0 items-center gap-2 px-2 text-[15px] font-[400] leading-[var(--line-height-compact)] tracking-[-0.04px] text-v2-text-text-base">
      <Icon name={props.icon} className="shrink-0 text-v2-icon-icon-muted" />
      <span className="flex min-w-0 truncate">{props.children}</span>
    </div>
  )
}
function lastSeparator(path: string) {
  return Math.max(0, path.lastIndexOf("/"), path.lastIndexOf("\\"))
}
export function SessionAncestorTrail(props: {
  sessionID: string
  parentID: string
  parentTitle?: string
  trailing: boolean
}) {
  const server = useServer()
  const language = useLanguage()
  const open = useOpenSessionRoute()
  const ancestors = useMemo(() => {
    const path: {
      id: string
      title: string
      direct: boolean
    }[] = []
    const seen = new Set([props.sessionID])
    let id: string | undefined = props.parentID
    while (id && !seen.has(id)) {
      seen.add(id)
      const info = server.ctx.data.session.get(id)
      path.unshift({
        id,
        title:
          sessionTitle(info?.title ?? (id === props.parentID ? props.parentTitle : undefined)) ??
          language.t("session.tab.session"),
        direct: id === props.parentID,
      })
      id = info?.parentID
    }
    return path
  }, [])
  return (
    <div className="flex min-w-0 max-w-full items-center">
      <div
        data-slot="session-title-ancestors"
        className="flex min-w-0 items-center overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {ancestors.map((ancestor, index) => (
          <>
            <button
              type="button"
              data-slot={ancestor.direct ? "session-title-parent" : "session-title-ancestor"}
              data-session-id={ancestor.id}
              title={ancestor.title}
              className="max-w-[min(200px,40vw)] shrink-0 truncate text-[15px] font-[530] leading-4 tracking-[-0.04px] text-v2-text-text-faint transition-colors hover:text-v2-text-text-muted"
              className={clsx({
                "ps-1": index() === 0,
              })}
              onClick={() => open(props.sessionID, ancestor.id)}
            >
              <bdi dir="auto">{ancestor.title}</bdi>
            </button>
            {index() < ancestors.length - 1 && <SessionHeaderSeparator gap={8} before={0} after={0} />}
          </>
        ))}
      </div>
      {props.trailing && <SessionHeaderSeparator gap={8} before={0} after={4} />}
    </div>
  )
}

// Opens a related session in the tab showing `from`, and records its parent so the tab's route stays consistent.
// `reveal` names a tool call or shell the opened timeline scrolls to and expands.
export function useOpenSessionRoute() {
  const server = useServer()
  const tabs = useTabs()
  const navigate = useNavigate()
  return (from: string, id: string, reveal?: string) => {
    const tab = tabs.store.find(
      (item) =>
        item.type === "session" &&
        item.server === server.key &&
        (item.sessionId === from || item.routeSessionId === from),
    )
    if (tab?.type === "session") tabs.rememberSessionRoute(tab, id, server.ctx.data.session.get(id)?.parentID)
    navigate(
      sessionHref(server.key, id),
      reveal
        ? {
            state: {
              reveal,
            },
          }
        : undefined,
    )
  }
}
export function SessionIdentityHeader(props: { sessionID: string; session?: SessionInfo }) {
  const server = useServer()
  const tabs = useTabs()
  const language = useLanguage()
  const pending = useMemo(() => tabs.pendingSession(server.key, props.sessionID), [])
  const tab = useMemo(
    () =>
      tabs.store.find(
        (item) =>
          item.type === "session" &&
          item.server === server.key &&
          (item.sessionId === props.sessionID || item.routeSessionId === props.sessionID),
      ),
    [],
  )
  const info = useMemo(() => {
    const current = tab
    return current ? tabs.info[tabKey(current)] : undefined
  }, [tab])
  const parentID = useMemo(() => {
    if (props.session?.parentID) return props.session.parentID
    const current = tab
    if (current?.type !== "session" || current.routeSessionId !== props.sessionID) return
    return current.routeParentId ?? current.sessionId
  }, [tab])
  const parent = useMemo(() => {
    const id = parentID
    return id ? server.ctx.data.session.get(id) : undefined
  }, [parentID])
  const parentTitle = useMemo(() => {
    const id = parentID
    const current = tab
    return sessionTitle(
      parent?.title ?? (current?.type === "session" && current.sessionId === id ? info?.title : undefined),
    )
  }, [parentID, tab, parent, info])
  const directory = useMemo(
    () => props.session?.location.directory ?? pending?.draft.directory ?? info?.directory,
    [pending, info],
  )
  const title = useMemo(
    () =>
      pending
        ? language.t("session.tab.session")
        : sessionTitle(props.session?.title ?? (parentID ? undefined : info?.title)),
    [pending, parentID, info],
  )
  const project = useMemo(() => {
    if (props.session) return server.ctx.projects.forSession(props.session)
    const projects = server.ctx.projects.list()
    const value = directory
    if (!value) return undefined
    const key = pathKey(value)
    return (
      projects.find(
        (item) => pathKey(item.worktree) === key || item.sandboxes?.some((sandbox) => pathKey(sandbox) === key),
      ) ?? server.ctx.sync.data.project.find((item) => isProjectDirectory(item, value))
    )
  }, [directory])
  return (
    (title || parentTitle) && (
      <SessionTitleHeader>
        <SessionHeaderLayout
          title={title}
          location={
            <>
              <SessionLocation
                project={project}
                directory={directory}
                compact={!!parentID}
                trailing={!!(title || parentID)}
              />
              {parentID && (
                <SessionAncestorTrail
                  sessionID={props.sessionID}
                  parentID={parentID}
                  parentTitle={parentTitle}
                  trailing={!!title}
                />
              )}
            </>
          }
        >
          <SessionWorkingIndicator sessionID={props.sessionID} />
          {title && (
            <h1
              data-slot={parentID ? "session-title-child" : undefined}
              dir="auto"
              className="w-fit truncate rounded-[6px] px-1 py-1.5 text-[13.5px] font-semibold leading-[18px] tracking-[-0.02em] text-v2-text-text-base"
              className={clsx({
                "max-w-[45%] shrink-0": !!parentID,
              })}
            >
              {title}
            </h1>
          )}
        </SessionHeaderLayout>
      </SessionTitleHeader>
    )
  )
}
