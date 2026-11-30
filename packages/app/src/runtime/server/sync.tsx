/** @jsxImportSource react */
import type { Config, Project } from "@/runtime/server/types"
import { createStore, type Store } from "@aicraft/ui/state"
import { createSetStore } from "@/runtime/persistence/set-store"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { type ServerSDK } from "./client"
import {
  bootstrapGlobal,
  loadGlobalConfigQuery,
  loadPathQuery,
  loadProjects,
  loadProjectsQuery,
} from "./global-sync/bootstrap"
import { createChildStoreManager } from "./global-sync/child-store"
import type { GlobalStore, ProjectMeta } from "./global-sync/types"
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { normalizeProjectInfo, updateProjectInfo } from "./global-sync/utils"
import { createPersisted } from "@/runtime/persistence/storage"
import { useConnectionSync } from "./server-sync/connection"
import type { Data } from "@aicraft/client/solid"
import { createWorktreeInventory, withWorktreeInventory, worktreeInventoryViewKey } from "@/workspaces/inventory"

/**
 * A server's synced project and config state.
 *
 * A hook, because it reads react-query: it runs during the render of the one component that owns a server
 * (`ServerControllerHost` in `./runtime`), never from an event handler.
 *
 * One store is the single subscription point. Components read it through
 * `useStore(ctx.sync.state, (state) => state.project)` and re-render when it changes; `path` and `config` land in the
 * same store from their queries, so a reader does not need a second subscription to see them arrive.
 */
export function useServerSync(serverSDK: ServerSDK, data: Data) {
  const language = useLanguage()
  const platform = usePlatform()
  const queryClient = useQueryClient()
  const connected = () => serverSDK.connection.status() === "connected"
  const [configQuery, pathQuery] = useQueries({
    queries: [
      {
        ...loadGlobalConfigQuery(serverSDK.scope),
        enabled: connected(),
      },
      {
        ...loadPathQuery(serverSDK.scope, null, serverSDK.api.location),
        enabled: connected(),
      },
    ],
  })
  const stores = useRef<
    | {
        globalState: Store<GlobalStore>
        setGlobalStore: ReturnType<typeof createSetStore<GlobalStore>>
      }
    | undefined
  >(undefined)
  if (!stores.current) {
    const globalState = createStore<GlobalStore>({
      project: [],
      provider_auth: {},
      path: { state: "", config: "", worktree: "", directory: "", home: "" },
      config: {} as Config,
    })
    stores.current = { globalState, setGlobalStore: createSetStore(globalState) }
  }
  const { globalState, setGlobalStore } = stores.current

  // `path` and `config` belong to their queries; mirroring them into the store is what lets a reader subscribe once
  // for everything this server knows.
  const path = pathQuery.data
  const config = configQuery.data
  useEffect(() => {
    if (path && globalState.getState().path !== path) setGlobalStore("path", path)
  }, [path])
  useEffect(() => {
    if (config && globalState.getState().config !== config) setGlobalStore("config", config)
  }, [config])

  // A live read of the store for non-reactive callers, such as handlers and the managers created below.
  const globalStore: GlobalStore = {
    get project() {
      return globalState.getState().project
    },
    get provider_auth() {
      return globalState.getState().provider_auth
    },
    get path() {
      return globalState.getState().path
    },
    get config() {
      return globalState.getState().config
    },
  }
  const liveStore = useRef(globalStore)
  liveStore.current = globalStore

  const owned = useRef<
    | {
        worktrees: ReturnType<typeof createWorktreeInventory>
        children: ReturnType<typeof createChildStoreManager>
      }
    | undefined
  >(undefined)
  if (!owned.current) {
    const worktrees = createWorktreeInventory({
      scope: serverSDK.scope,
      queryClient,
      api: () => serverSDK.api.worktree,
      updated: (projectID, items) => {
        setGlobalStore("project", (projects: Project[]) =>
          projects.map((project) => (project.id === projectID ? withWorktreeInventory(project, items) : project)),
        )
        for (const key of [
          worktreeInventoryViewKey(serverSDK.scope, projectID),
          worktreeInventoryViewKey(serverSDK.scope),
        ]) {
          queryClient.setQueryData<Project[]>(key, (projects) =>
            projects?.map((project) => (project.id === projectID ? withWorktreeInventory(project, items) : project)),
          )
        }
      },
    })
    owned.current = {
      worktrees,
      children: createChildStoreManager({
        scope: serverSDK.scope,
        persist: createPersisted,
        platform,
        translate: language.t,
        data,
        global: {
          get path() {
            return liveStore.current.path
          },
        },
      }),
    }
  }
  const { worktrees, children } = owned.current

  const bootstrap = useQuery({
    queryKey: [serverSDK.scope, "bootstrap"],
    queryFn: async () => {
      await bootstrapGlobal({
        serverAPI: serverSDK.api,
        scope: serverSDK.scope,
        setGlobalStore,
        queryClient,
      })
      return Date.now()
    },
    enabled: connected(),
  })
  const connection = useConnectionSync({
    status: serverSDK.connection.status,
    invalidate: () => {
      void queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] === serverSDK.scope,
        refetchType: "none",
      })
    },
    // The first `connected` status enables the bootstrap query, which loads on its own. Once an earlier stream
    // reported `connected`, a fetch it started may still be running and may have read nothing, so going live replaces
    // it rather than joining it.
    connected: (info) => {
      if (info.restart)
        void bootstrap.refetch({
          cancelRefetch: true,
        })
    },
  })

  // Mirrors the server's list: unarchived projects, most recently active first. Unknown projects join the list and
  // archived ones leave it.
  function applyProjectUpdate(update: Parameters<typeof updateProjectInfo>[1]) {
    setGlobalStore("project", (projects: Project[]) => {
      const rest = projects.filter((project) => project.id !== update.id)
      if (update.time.archived) return rest
      const previous = projects.find((project) => project.id === update.id)

      // The wire payload carries no worktrees; keep the inventory this project already loaded.
      const next = withWorktreeInventory(
        previous ? updateProjectInfo(previous, update) : normalizeProjectInfo(update),
        worktrees.cached(update.id),
      )
      return [...rest, next].toSorted(
        (a, b) => b.time.active - a.time.active || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      )
    })
  }

  // A deleted project leaves the list at once, before any refetch; its sessions arrive as session.deleted.
  function applyProjectDeleted(projectID: string) {
    setGlobalStore("project", (projects: Project[]) => projects.filter((project) => project.id !== projectID))
  }

  // Observes the list the bootstrap loads without fetching it again, so readers can tell "no projects" from "not loaded".
  const projectsQuery = useQuery({
    ...loadProjectsQuery(serverSDK.scope, serverSDK.api.project),
    enabled: false,
  })
  const refreshProjects = () =>
    loadProjects({
      scope: serverSDK.scope,
      project: serverSDK.api.project,
      setGlobalStore,
      queryClient,
    })

  /*
   * The event stream is one subscription for the controller's lifetime. Its handler is read through a ref, so it
   * always runs the latest render's closures instead of a first-render snapshot.
   */
  const latest = useRef({ connection, applyProjectUpdate, applyProjectDeleted, worktrees, bootstrap })
  latest.current = { connection, applyProjectUpdate, applyProjectDeleted, worktrees, bootstrap }
  const unsubscribe = useRef<VoidFunction | undefined>(undefined)
  if (!unsubscribe.current)
    unsubscribe.current = serverSDK.event.listen((event) => {
      const live = latest.current
      live.connection.handleEvent({
        type: event.type,
      })
      if (event.type === "project.updated") live.applyProjectUpdate(event.data)
      if (event.type === "project.deleted") live.applyProjectDeleted(event.data.projectID)
      if (event.type === "worktree.updated") {
        void live.worktrees.list(event.data.projectID)
        void live.bootstrap.refetch()
        return
      }
      if (!event.location && (event.type === "config.updated" || event.type === "agent.updated"))
        void live.bootstrap.refetch()
    })
  useEffect(() => () => unsubscribe.current?.(), [])

  const projectApi = {
    update: applyProjectUpdate,
    ready: () => projectsQuery.isSuccess,
    refresh: refreshProjects,
    meta(directory: string, patch: ProjectMeta) {
      children.projectMeta(directory, patch)
    },
  }
  const updateConfigMutation = useMutation({
    mutationFn: async (config: Config) => {
      // TODO: Restore config updates when the V2 client exposes a config API.
      // await serverSDK.api.experimental.config.update({ config })
      throw new Error(`Config updates are unavailable: ${Object.keys(config).length} fields were not saved`)
    },
    onSuccess: () => {
      void bootstrap.refetch()
      data.location.provider.invalidate()
      data.location.model.invalidate()
      void Promise.all([data.location.provider.sync(), data.location.model.sync()])
    },
  })
  return {
    /** The subscription point for everything this server syncs; read it with `useStore`. */
    state: globalState,
    /** A live read of the same store, for handlers and non-rendering callers. */
    data: globalStore,
    set: setGlobalStore,
    child: children.child,
    updateConfig: updateConfigMutation.mutateAsync,
    project: projectApi,
    worktrees,
  }
}
export type ServerSync = ReturnType<typeof useServerSync>
