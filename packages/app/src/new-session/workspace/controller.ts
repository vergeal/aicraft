/** @jsxImportSource react */
import { useEffect, useMemo } from "react"
import { createStore } from "@aicraft/ui/react"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { useSettings } from "@/settings/model"
import { useTabs } from "@/shell/tabs/tabs"
import { ServerConnection } from "@/runtime/server/registry"
import { normalizeProjectInfo } from "@/runtime/server/global-sync/utils"
import { sameDirectory } from "@aicraft/util/path"
import {
  isWorkspaceDirectory,
  isWorkspaceSelection,
  workspaceDefaultSelection,
  workspaceSelectionDirectories,
} from "@/workspaces/paths"
export function resolveNewSessionWorktree(input: { enabled: boolean; selected?: string; fallback?: string }) {
  if (!input.enabled) return "main"
  if (input.selected) return input.selected
  return input.fallback ?? "main"
}
export function resolveNewSessionBranch(input: {
  worktree: string
  directory: string
  createBranch?: string
  worktreeBranch: (worktree: string) => string | undefined
}) {
  if (input.worktree === "create" && input.createBranch) return input.createBranch
  const directory = input.worktree === "main" || input.worktree === "create" ? input.directory : input.worktree
  return input.worktreeBranch(directory)
}
export function resolveNewSessionGit(input: { projectVcs?: string; branch?: string }) {
  return input.projectVcs === "git" || input.branch !== undefined
}
export function cycleNewSessionWorktree(input: { current: string; existing?: string }) {
  if (input.current === "main") return "create"
  if (input.current === "create") return input.existing ?? "main"
  return "main"
}
export function createNewSessionWorkspaceController(input: {
  selectedWorktree: () => string | undefined
  selectedBranch: () => string | undefined
  setSelectedWorktree: (worktree: string | undefined) => void
  setSelectedBranch: (branch: string | undefined) => void
}) {
  const sdk = useWorkspaceLocation()
  const serverSDK = useServerSDK()
  const data = useData()
  const settings = useSettings()
  const tabs = useTabs()
  const [state, setState] = createStore<{
    existing?: {
      projectID: string
      directory: string
    }
  }>({})
  const currentProject = useMemo(() => {
    const projectID = data.location.info({
      directory: sdk().directory,
    })?.project.id
    const current = projectID ? data.project.get(projectID) : undefined
    return current ? normalizeProjectInfo(current) : undefined
  }, [])
  const worktreeSource = useMemo(() => {
    const project = currentProject
    return project
      ? {
          projectID: project.id,
          directory: project.worktree,
        }
      : undefined
  }, [currentProject])
  const [worktrees, worktreeActions] = createResource(worktreeSource, async (source) => ({
    projectID: source.projectID,
    items: await serverSDK.api.worktree
      .list({
        projectID: source.projectID,
      })
      .catch(() => (currentProject?.id === source.projectID ? currentProject?.worktrees : undefined) ?? []),
  }))
  useEffect(() => {
    return serverSDK.event.listen((event) => {
      if (event.type === "worktree.updated" && event.data.projectID === currentProject?.id)
        void worktreeActions.refetch()
    })
  }, [])
  // `latest` only skips Suspense once the resource has resolved at least once. Before that it
  // behaves like a plain read, which holds the transition that opens the New Session tab until
  // the worktree list returns.
  const worktreesLoaded = () => worktrees.state === "ready" || worktrees.state === "refreshing"
  const worktreeItems = useMemo(() => {
    const project = currentProject
    if (!project) return []
    if (!worktreesLoaded()) return project.worktrees
    const loaded = worktrees.latest
    return loaded?.projectID === project.id ? loaded.items : project.worktrees
  }, [currentProject])
  const worktreeDirectories = useMemo(() => {
    const project = currentProject
    if (!project) return []
    return workspaceSelectionDirectories(project, worktreeItems)
  }, [currentProject, worktreeItems])
  const managedWorktrees = useMemo(() => {
    const project = currentProject
    if (!project) return 0
    return worktreeItems.filter(
      (item) => item.strategy !== undefined && !sameDirectory(project.worktree, item.directory),
    ).length
  }, [currentProject, worktreeItems])
  const visible = useMemo(
    () =>
      resolveNewSessionGit({
        projectVcs: currentProject?.vcs,
        branch: data.location.vcs.info({
          directory: sdk().directory,
        })?.branch.current,
      }),
    [currentProject],
  )
  const selected = useMemo(() => {
    const project = currentProject
    const worktree = input.selectedWorktree()
    if (!project || !worktree) return
    if (isWorkspaceSelection(project, worktree)) return worktree

    // A saved choice may only exist in the server inventory. Keep it until the list can confirm it,
    // otherwise the selector falls back to Local while loading and a submit would target the wrong directory.
    if (!worktreesLoaded()) return worktree
    return worktreeDirectories.some((item) => sameDirectory(item, worktree)) ? worktree : undefined
  }, [currentProject, worktreeDirectories])
  const fallback = useMemo(() => {
    const project = currentProject
    if (!project) return "main"
    return workspaceDefaultSelection(settings.workspaces.defaultDestination())
  }, [currentProject])
  const value = useMemo(
    () =>
      resolveNewSessionWorktree({
        enabled: visible,
        selected: selected,
        fallback: fallback,
      }),
    [visible, selected, fallback],
  )
  const projectRoot = useMemo(() => currentProject?.worktree ?? sdk().directory, [currentProject])
  const branchDirectory = () => (value === "create" ? projectRoot : sdk().directory)
  useEffect(() => {
    void Promise.all([
      data.location.syncInfo({
        directory: sdk().directory,
      }),
      data.project.sync(),
      data.location.vcs.sync({
        directory: sdk().directory,
      }),
    ]).catch(() => undefined)
  }, [])
  useEffect(() => {
    if (value !== "create" || sameDirectory(projectRoot, sdk().directory)) return
    void data.location.vcs
      .sync({
        directory: projectRoot,
      })
      .catch(() => undefined)
  }, [value, projectRoot])
  // Only the selected worktree feeds the branch label. Syncing every worktree in the inventory boots
  // each one on the server, which then emits `agent.updated` and makes the client run the full
  // catalog fan-out for every directory.
  useEffect(() => {
    const selection = value
    if (selection === "main" || selection === "create") return
    const project = currentProject
    if (project)
      setState("existing", {
        projectID: project.id,
        directory: selection,
      })
    void data.location.vcs
      .sync({
        directory: selection,
      })
      .catch(() => undefined)
  }, [value, currentProject])
  const branch = useMemo(
    () =>
      resolveNewSessionBranch({
        worktree: value,
        directory: branchDirectory(),
        createBranch: input.selectedBranch(),
        worktreeBranch: (worktree) =>
          data.location.vcs.info({
            directory: worktree,
          })?.branch.current,
      }),
    [value],
  )
  const remember = () => {
    if (!currentProject) return
    tabs.initializeDraftWorktrees(ServerConnection.key(serverSDK.server), sdk().directory, fallback)
  }
  const select = (worktree: string) => {
    input.setSelectedBranch(undefined)
    input.setSelectedWorktree(worktree)
    remember()
  }

  // The remembered worktree may have been removed since it was selected. Cycling to a directory the
  // inventory no longer contains would resolve back to the fallback and leave the cycle stuck.
  const existing = () => {
    const project = currentProject
    const previous = state.existing
    if (!project || previous?.projectID !== project.id) return
    if (!worktreeDirectories.some((item) => sameDirectory(item, previous.directory))) return
    return previous.directory
  }
  return {
    selection: {
      value,
      workspace: useMemo(() => {
        const project = currentProject
        const current = value
        if (current === "create") return true
        if (current === "main" || !project) return false
        if (isWorkspaceDirectory(project, current) || !worktreesLoaded()) return true
        return worktreeDirectories.some((item) => sameDirectory(item, current))
      }, [currentProject, value, worktreeDirectories]),
      reset: () => {
        input.setSelectedWorktree(undefined)
        input.setSelectedBranch(undefined)
      },
      remember,
      set: select,
      branch: (branch: string) => input.setSelectedBranch(branch),
      cycle: () =>
        select(
          cycleNewSessionWorktree({
            current: value,
            existing: existing(),
          }),
        ),
    },
    project: {
      root: projectRoot,
      workspaces: worktreeDirectories,
      managed: managedWorktrees,
      git: visible,
    },
    bar: {
      visible,
      branch,
    },
    branches: (search: string, signal?: AbortSignal) =>
      serverSDK.api.vcs.branch
        .list(
          {
            location: {
              directory: projectRoot,
            },
            search,
            limit: 50,
          },
          {
            signal,
          },
        )
        .then((response) => response.data),
  }
}
export type NewSessionWorkspaceController = ReturnType<typeof createNewSessionWorkspaceController>
