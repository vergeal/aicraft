/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { JSX } from "react"
import { Component } from "@aicraft/ui/react"
import { useEffect, useMemo } from "react"
import { createStore } from "@aicraft/ui/react"
import type { SessionInfo } from "@aicraft/client/promise"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@aicraft/ui/button"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Menu } from "@aicraft/ui/menu"
import { Tooltip } from "@aicraft/ui/tooltip"
import { useDialog } from "@aicraft/ui/context/dialog"
import { ConfirmDialog } from "@aicraft/ui/confirm-dialog"
import { containsDirectory, getFilename } from "@aicraft/util/path"
import { useLanguage } from "@/runtime/i18n/language"
import { useServer } from "@/runtime/server/current"
import { showToast } from "@/shell/notifications/toast"
import { getRelativeTime } from "@/shell/time"
import { sessionLabel } from "@/session/title"
import { pathKey } from "@/workspaces/path-key"
import { worktreeInventoryKey } from "@/workspaces/inventory"
import { SettingsList } from "@/settings/list"
import { useTabs } from "@/shell/tabs/tabs"
import { useHostApis } from "@/runtime/plugin/root"
import { ServerConnection } from "@/runtime/server/registry"
import type { Project } from "@/runtime/server/types"
import {
  filterWorkspaceInventory,
  inspectWorkspaceDeletion,
  managedWorkspaceDirectories,
  mergeWorkspaceSessionInventory,
  removeWorkspacesSequentially,
  sessionsForWorkspace,
  type WorkspaceDeleteInspection,
  workspaceInventory,
} from "@/workspaces/paths"
import { listAllSessions } from "@/session/list"
import type { ServerScope } from "@/runtime/server/scope"
import { workspaceInventoryQuery } from "./queries"
import { SettingsPageHeader } from "@/settings/page-header"
import { useSettingsSurface } from "@/settings/surface"
/** Sessions shown in a card before the expand control appears. */
const SESSION_PREVIEW = 5
type Workspace = {
  directory: string
  project: Project
}
export const SettingsWorkspaces: Component<{
  activeDirectory?: string
  resetProjectFilter?: () => number
  projectID?: string
  headerAction?: JSX.Element
}> = (props) => {
  const dialog = useDialog()
  const language = useLanguage()
  const server = useServer()
  const serverSDK = server.ctx.sdk
  const queryClient = useQueryClient()
  const data = server.ctx.data
  const tabs = useTabs()
  const hostApis = useHostApis()
  const surface = useSettingsSurface()
  const [store, setStore] = createStore<{
    project: string
    transaction: "confirm" | "running" | undefined
    deleting: string[]
    removing: string[]
  }>({
    project: "all",
    transaction: undefined,
    deleting: [],
    removing: [],
  })
  useEffect(() => {
    if (props.projectID) {
      setStore("project", props.projectID)
      return
    }
    props.resetProjectFilter?.()
    setStore("project", "all")
  }, [])
  const projectQuery = useQuery(() => ({
    ...workspaceInventoryQuery(server.ctx, queryClient, props.projectID),
    enabled: serverSDK.connection.status() === "connected",
    refetchOnMount: true,
  }))
  const inventory = useMemo(() => (projectQuery.isPending ? [] : (projectQuery.data ?? [])), [])
  const workspaces = useMemo(() => workspaceInventory(inventory), [inventory])
  const projects = useMemo(
    () => inventory.filter((project) => managedWorkspaceDirectories(project).length > 0),
    [inventory],
  )
  const projectName = (project: Project) => project.name || getFilename(project.worktree)
  const projectOptions = useMemo(
    () => [
      {
        id: "all",
        label: language.t("settings.workspaces.filter.all"),
      },
      ...projects.map((project) => ({
        id: project.id,
        label: projectName(project),
      })),
    ],
    [projects],
  )
  const selectedProject = useMemo(
    () =>
      props.projectID
        ? props.projectID
        : store.project === "all" || projects.some((project) => project.id === store.project)
          ? store.project
          : "all",
    [projects],
  )
  const filtered = useMemo(() => filterWorkspaceInventory(workspaces, selectedProject), [workspaces, selectedProject])
  const captureDeleteContext = () => {
    const sdk = serverSDK
    return {
      sdk,
      data,
      server: ServerConnection.key(sdk.server),
      activeDirectory: props.activeDirectory,
    }
  }

  // Fetch sessions per workspace directory instead of paging through every session on the server.
  const loadSessions = async (directories: readonly string[], context = captureDeleteContext()) => {
    const fetched = await Promise.all(
      directories.map((directory) =>
        listAllSessions(context.sdk.api.session, {
          order: "desc",
          directory,
        }),
      ),
    )
    const sessions = fetched.flat()
    return mergeWorkspaceSessionInventory(sessions, context.data.session.list())
  }
  const workspaceDirectories = useMemo(() => workspaces.map((workspace) => workspace.directory), [workspaces])
  const sessionQuery = useQuery(() => ({
    queryKey: [
      serverSDK.scope,
      null,
      "settings-workspace-sessions",
      workspaceDirectories.map((directory) => String(pathKey(directory))),
    ] as const,
    queryFn: () => loadSessions(workspaceDirectories),
    enabled: serverSDK.connection.status() === "connected" && workspaceDirectories.length > 0,
    placeholderData: (previous) => previous,
    refetchOnMount: "always",
  }))
  const sessionsByWorkspace = useMemo(() => {
    const sessions = mergeWorkspaceSessionInventory(
      sessionQuery.isPending ? [] : (sessionQuery.data ?? []),
      data.session.list(),
    )
    return new Map(
      workspaces.map((workspace) => [
        pathKey(workspace.directory),
        sessionsForWorkspace(sessions, workspace.directory),
      ]),
    )
  }, [workspaces])
  const workspaceSessions = (workspace: Workspace) => sessionsByWorkspace.get(pathKey(workspace.directory)) ?? []
  const workspacesWithoutSessions = useMemo(() => {
    if (sessionQuery.isPending || sessionQuery.isError || sessionQuery.isPlaceholderData) return []
    return filtered.filter((workspace) => workspaceSessions(workspace).length === 0)
  }, [filtered])
  const sessionCount = (workspace: Workspace) => {
    const count = workspaceSessions(workspace).length
    if (!count && sessionQuery.isPending) return language.t("session.messages.loading")
    if (!count && sessionQuery.isError) return language.t("common.requestFailed")
    if (selectedProject !== "all")
      return language.plural("settings.workspaces.sessions.filtered", count, {
        count,
      })
    const project = projectName(workspace.project)
    const label = language.plural("settings.workspaces.sessions", count, {
      count,
      project,
    })
    const start = label.lastIndexOf(project)
    if (start < 0) return label
    return (
      <>
        {label.slice(0, start)}
        <span className="settings-workspaces-meta-project">{project}</span>
        {label.slice(start + project.length)}
      </>
    )
  }
  const lastActive = (workspace: Workspace) => {
    const updated = workspaceSessions(workspace)[0]?.time.updated
    if (!updated) return undefined
    return getRelativeTime(new Date(updated).toISOString(), language.t)
  }
  const sessionTime = (session: SessionInfo) => {
    if (!session.time.updated) return undefined
    return getRelativeTime(new Date(session.time.updated).toISOString(), language.t)
  }
  const inspect = async (workspace: Workspace, context = captureDeleteContext()) => {
    const [working, branch, sessions] = await Promise.all([
      context.sdk.api.vcs.status({
        location: {
          directory: workspace.directory,
        },
      }),
      context.sdk.api.vcs.diff({
        location: {
          directory: workspace.directory,
        },
        mode: "branch",
      }),
      loadSessions([workspace.directory], context),
    ])
    const result = inspectWorkspaceDeletion({
      workspace: workspace.directory,
      activeDirectory: context.activeDirectory,
      sessions,
      status: working.data.length > 0 || branch.data.length > 0 ? "dirty" : "clean",
    })
    return {
      result,
      sessions,
    }
  }
  const inspectionMessages = (result: WorkspaceDeleteInspection) => {
    const messages = [
      result.active ? language.t("settings.workspaces.delete.blocked.active") : undefined,
      result.linked ? language.t("settings.workspaces.delete.blocked.linked") : undefined,
      result.dirty ? language.t("workspace.status.dirty") : undefined,
    ].filter((message): message is string => message !== undefined)
    return messages
  }
  const blocked = (result: WorkspaceDeleteInspection) => {
    showToast({
      variant: "error",
      title: language.t("workspace.delete.failed.title"),
      description: result.active
        ? language.t("settings.workspaces.delete.blocked.active")
        : inspectionMessages(result)[0],
    })
  }
  const remove = async (workspace: Workspace, force = false, context = captureDeleteContext()) => {
    const key = String(pathKey(workspace.directory))
    setStore("deleting", (items) => [...items, key])
    try {
      const preflight = await inspect(workspace, context)

      // An active worktree is never removed, even by the single-delete path that passes `force`.
      if (preflight.result.active) {
        blocked(preflight.result)
        return
      }
      if (!force && (preflight.result.linked || preflight.result.dirty)) {
        blocked(preflight.result)
        return
      }
      const removed = await context.sdk.api.worktree
        .remove({
          projectID: workspace.project.id,
          directory: workspace.directory,
          force,
        })
        .then(() => true)
        .catch((error) => {
          showToast({
            variant: "error",
            title: language.t("workspace.delete.failed.title"),
            description: error instanceof Error ? error.message : language.t("common.requestFailed"),
          })
          return false
        })
      if (!removed) return
      setStore("removing", (items) => [...items, key])
      await new Promise((resolve) => setTimeout(resolve, 150))
      tabs.store.forEach((tab) => {
        if (tab.type !== "draft" || tab.server !== context.server) return
        const directoryMatches = containsDirectory(workspace.directory, tab.directory)
        const worktreeMatches = tab.worktree && containsDirectory(workspace.directory, tab.worktree)
        if (!directoryMatches && !worktreeMatches) return
        tabs.updateDraft(tab.draftID, {
          directory: directoryMatches ? workspace.project.worktree : tab.directory,
          worktree: undefined,
        })
      })
      hostApis.workspaceRemoved({
        server: context.server,
        directory: workspace.directory,
      })
      await queryClient.invalidateQueries({
        queryKey: worktreeInventoryKey(context.sdk.scope, workspace.project.id),
      })
      await queryClient.invalidateQueries({
        queryKey: [context.sdk.scope, "settings-workspace-inventory"],
      })
    } finally {
      setStore("deleting", (items) => items.filter((item) => item !== key))
      setStore("removing", (items) => items.filter((item) => item !== key))
    }
  }
  let inspectionID = 0
  const releaseConfirmation = () => {
    if (store.transaction === "confirm") setStore("transaction", undefined)
  }
  const transact = async (task: () => Promise<void>) => {
    if (store.transaction !== "confirm") return
    setStore("transaction", "running")
    try {
      await task()
    } catch (error) {
      showToast({
        variant: "error",
        title: language.t("workspace.delete.failed.title"),
        description: error instanceof Error ? error.message : language.t("common.requestFailed"),
      })
    } finally {
      setStore("transaction", undefined)
    }
  }
  const confirmDelete = (workspace: Workspace) => {
    if (store.transaction) return
    const context = captureDeleteContext()
    const current = ++inspectionID
    setStore("transaction", "confirm")
    void dialog.push(
      () => (
        <DialogDeleteWorkspace
          workspace={workspace}
          scope={context.sdk.scope}
          inspectionID={current}
          inspect={() => inspect(workspace, context)}
          inspectionMessages={inspectionMessages}
          onDelete={() => {
            // The dialog releases the confirm transaction as it closes; claim it again before running the removal.
            setStore("transaction", "confirm")
            return transact(() => remove(workspace, true, context))
          }}
        />
      ),
      releaseConfirmation,
    )
  }
  const removeAll = async (inventory: Workspace[], context: ReturnType<typeof captureDeleteContext>) => {
    await removeWorkspacesSequentially(inventory, (workspace) => remove(workspace, false, context))
  }
  const confirmDeleteAll = () => {
    if (store.transaction) return
    const context = captureDeleteContext()
    const inventory = [...filtered]
    setStore("transaction", "confirm")
    void dialog.push(
      () => (
        <DialogDeleteWorkspaces
          title={language.t("settings.workspaces.deleteAll")}
          confirmation={language.plural("settings.workspaces.deleteAll.confirm", inventory.length)}
          warning={language.t("settings.workspaces.deleteAll.warning")}
          onDelete={() => transact(() => removeAll(inventory, context))}
        />
      ),
      releaseConfirmation,
    )
  }
  const confirmDeleteWithoutSessions = () => {
    if (store.transaction || workspacesWithoutSessions.length === 0) return
    const context = captureDeleteContext()
    const inventory = [...workspacesWithoutSessions]
    setStore("transaction", "confirm")
    void dialog.push(
      () => (
        <DialogDeleteWorkspaces
          title={language.t("settings.workspaces.deleteWithoutSessions")}
          confirmation={language.plural("settings.workspaces.deleteWithoutSessions.confirm", inventory.length)}
          warning={language.t("settings.workspaces.deleteWithoutSessions.warning")}
          onDelete={() => transact(() => removeAll(inventory, context))}
        />
      ),
      releaseConfirmation,
    )
  }
  return (
    <>
      <SettingsPageHeader
        className="settings-workspaces-header"
        title={language.t("settings.tab.workspaces")}
        description={language.t("settings.workspaces.description")}
        actions={props.headerAction}
      />

      <div className="settings-tab-body settings-workspaces">
        {filtered.length > 0 && (
          <div className="settings-workspaces-toolbar">
            <span className="settings-section-title">
              {language.plural("settings.workspaces.count", filtered.length)}
            </span>
            <div className="settings-workspaces-toolbar-actions">
              {!props.projectID && projects.length > 1 && (
                <Menu placement="bottom-end" gutter={6}>
                  <Menu.Trigger as={Button} size="small" variant="ghost-muted" className="max-w-48">
                    <span className="min-w-0 truncate">
                      {projectOptions.find((option) => option.id === selectedProject)?.label}
                    </span>
                    <Icon name="chevron-down" size="small" className="shrink-0 text-v2-icon-icon-muted" />
                  </Menu.Trigger>
                  {createPortal(
                    <Menu.Content>
                      {projectOptions.map((option) => (
                        <Menu.Item onSelect={() => setStore("project", option.id)}>
                          <span className="min-w-0 flex-1 truncate">{option.label}</span>
                          {selectedProject === option.id && <Icon name="check" size="small" className="shrink-0" />}
                        </Menu.Item>
                      ))}
                    </Menu.Content>,
                    document.body,
                  )}
                </Menu>
              )}
              <Menu placement="bottom-end" gutter={4}>
                <Menu.Trigger
                  as={IconButton}
                  type="button"
                  variant="ghost-muted"
                  size="small"
                  aria-label={language.t("common.moreOptions")}
                  disabled={!!store.transaction}
                  icon={<Icon name="outline-dots" size="small" />}
                />
                {createPortal(
                  <Menu.Content>
                    {workspacesWithoutSessions.length > 0 && (
                      <>
                        <Menu.Item onSelect={confirmDeleteWithoutSessions}>
                          {language.t("settings.workspaces.deleteWithoutSessions")}
                        </Menu.Item>
                        <Menu.Separator />
                      </>
                    )}
                    <Menu.Item onSelect={confirmDeleteAll}>
                      <span className="settings-workspaces-delete-all">
                        {language.t("settings.workspaces.deleteAll")}
                      </span>
                    </Menu.Item>
                  </Menu.Content>,
                  document.body,
                )}
              </Menu>
            </div>
          </div>
        )}

        <div className="settings-workspaces-inventory" data-empty={filtered.length === 0}>
          <SettingsList>
            <div className="settings-workspaces-empty-motion" data-visible={filtered.length === 0}>
              <div className="settings-workspaces-empty">
                {!projectQuery.isPending && !projectQuery.isError ? (
                  <>
                    <span className="settings-workspaces-empty-title">{language.t("settings.workspaces.empty")}</span>
                    <span>{language.t("settings.workspaces.empty.description")}</span>
                    <Button size="small" variant="contrast" onClick={() => surface.open("projects")}>
                      {language.t("settings.workspaces.empty.open")}
                    </Button>
                  </>
                ) : (
                  language.t(projectQuery.isPending ? "common.loading" : "common.requestFailed")
                )}
              </div>
            </div>
            <Key each={filtered} by={(workspace) => `${workspace.project.id}:${pathKey(workspace.directory)}`}>
              {(workspace) => {
                const linked = () => workspaceSessions(workspace())
                const key = () => String(pathKey(workspace().directory))
                const deleting = () => store.deleting.includes(key())
                const [sessionsExpanded, setSessionsExpanded] = createSignal(false)
                const visibleSessions = () => (sessionsExpanded ? linked() : linked().slice(0, SESSION_PREVIEW))
                return (
                  <div className="settings-workspaces-row-motion" data-removing={store.removing.includes(key())}>
                    <div className="settings-workspaces-row">
                      <div className="settings-workspaces-row-header">
                        <div className="settings-workspaces-copy">
                          <div className="settings-workspaces-main">
                            <WorkspacePath directory={workspace().directory} />
                          </div>
                          <span className="settings-workspaces-meta">{sessionCount(workspace())}</span>
                        </div>
                        <div className="settings-workspaces-row-actions">
                          {deleting() ? (
                            <span className="settings-workspaces-active">
                              {language.t("workspace.lifecycle.deleting")}
                            </span>
                          ) : (
                            <>
                              {lastActive(workspace()) && (
                                <Tooltip
                                  value={language.t("settings.workspaces.lastActiveSession")}
                                  placement="top-end"
                                >
                                  <span tabIndex={0} className="settings-workspaces-active">
                                    {lastActive(workspace())}
                                  </span>
                                </Tooltip>
                              )}
                              <IconButton
                                type="button"
                                variant="ghost-muted"
                                size="small"
                                className="settings-workspaces-delete"
                                aria-label={language.t("workspace.delete.confirm", {
                                  name: getFilename(workspace().directory),
                                })}
                                disabled={!!store.transaction}
                                icon={<Icon name="outline-trash" size="small" />}
                                onClick={() => confirmDelete(workspace())}
                              />
                            </>
                          )}
                        </div>
                      </div>
                      {linked().length > 0 && (
                        <div className="settings-workspaces-sessions">
                          {visibleSessions().map((session) => (
                            <div className="settings-workspaces-session">
                              <span>{sessionLabel(session)}</span>
                              {(linked().length > 1 ? sessionTime(session) : undefined) && (
                                <span className="settings-workspaces-session-time">
                                  {linked().length > 1 ? sessionTime(session) : undefined}
                                </span>
                              )}
                            </div>
                          ))}
                          {linked().length > SESSION_PREVIEW && (
                            <Button
                              type="button"
                              size="small"
                              variant="ghost-muted"
                              className="settings-workspaces-more"
                              onClick={() => setSessionsExpanded((value) => !value)}
                            >
                              {language.t(
                                sessionsExpanded ? "settings.workspaces.showLess" : "settings.workspaces.showMore",
                              )}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              }}
            </Key>
          </SettingsList>
        </div>
      </div>
    </>
  )
}
function WorkspacePath(props: { directory: string }) {
  const [directoryTruncated, setDirectoryTruncated] = createSignal(false)
  const [nameTruncated, setNameTruncated] = createSignal(false)
  const truncated = () => directoryTruncated || nameTruncated
  const name = () => getFilename(props.directory)
  // The inserted separator is the path's own, so a Windows path keeps "\" and a POSIX one "/".
  const separator = () => (props.directory.includes("\\") ? "\\" : "/")
  // Both segments ellipsize inside the row, so measure each: a long file name alone still truncates the path.
  const measure = (set: (value: boolean) => void) => (element: HTMLElement) =>
    createResizeObserver(element, () => set(element.scrollWidth > element.clientWidth))
  return (
    <Tooltip
      value={props.directory}
      placement="top-start"
      disabled={!truncated()}
      contentClass="max-w-[calc(100vw-32px)] break-all"
    >
      <span
        tabIndex={truncated() ? 0 : undefined}
        dir="ltr"
        aria-label={props.directory}
        data-truncated={truncated() ? "true" : undefined}
        className="settings-workspaces-path"
      >
        <span ref={measure(setDirectoryTruncated)}>{props.directory.slice(0, -name().length)}</span>
        <span ref={measure(setNameTruncated)} data-separator={separator()} className="settings-workspaces-path-name">
          {name()}
        </span>
      </span>
    </Tooltip>
  )
}
function DialogDeleteWorkspaces(props: {
  title: string
  confirmation: string
  warning: string
  onDelete: () => Promise<void>
}) {
  const dialog = useDialog()
  const language = useLanguage()
  const remove = () => {
    const deleting = props.onDelete()
    dialog.close()
    void deleting
  }
  return (
    <Dialog fit>
      <DialogHeader>
        <DialogTitleGroup
          title={props.title}
          description={
            <div className="flex flex-col gap-2">
              <div>{props.confirmation}</div>
              <div>{props.warning}</div>
            </div>
          }
        />
      </DialogHeader>
      <DialogFooter>
        <Button type="button" variant="neutral" autoFocus onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button type="button" variant="danger" onClick={remove}>
          {language.t("settings.workspaces.delete.button")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
function DialogDeleteWorkspace(props: {
  workspace: Workspace
  scope: ServerScope
  inspectionID: number
  inspect: () => Promise<{
    result: WorkspaceDeleteInspection
    sessions: SessionInfo[]
  }>
  inspectionMessages: (result: WorkspaceDeleteInspection) => string[]
  onDelete: () => Promise<void>
}) {
  const language = useLanguage()
  const status = useQuery(() => ({
    queryKey: [props.scope, pathKey(props.workspace.directory), "workspace-delete-status", props.inspectionID] as const,
    queryFn: props.inspect,
    staleTime: 0,
  }))
  const descriptions = () => {
    if (status.isPending) return []
    if (status.isError) return [language.t("workspace.status.error")]
    if (!status.data) return []
    return props.inspectionMessages(status.data.result)
  }
  return (
    <ConfirmDialog
      title={language.t("workspace.delete.confirm", {
        name: getFilename(props.workspace.directory),
      })}
      description={
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-11-regular text-v2-text-text-faint">
              {language.t(status.isPending ? "workspace.status.checking" : "workspace.delete.location")}
            </span>
            <code className="block w-fit max-w-full rounded-[4px] bg-v2-background-bg-layer-02 px-2 py-1 font-mono text-[13px] font-normal leading-[var(--line-height-compact)] text-v2-text-text-base break-all">
              {props.workspace.directory}
            </code>
          </div>
          <div>{language.t("settings.workspaces.delete.warning")}</div>
          {descriptions().map((description) => (
            <div>{description}</div>
          ))}
        </div>
      }
      confirmLabel={language.t("workspace.delete.button")}
      cancelLabel={language.t("common.cancel")}
      tone="danger"
      onConfirm={() => void props.onDelete()}
    />
  )
}
