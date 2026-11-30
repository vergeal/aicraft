/** @jsxImportSource react */
import { createStore } from "@aicraft/ui/state"
import { createSetStore } from "@/runtime/persistence/set-store"
import { Persist, createPersisted } from "@/runtime/persistence/storage"
import type { Platform } from "@/runtime/platform/platform"
import type { Path } from "@/runtime/server/types"
import type { ProjectMeta, State } from "./types"
import { createDirectoryCacheState, transitionDirectoryCache, type DirectoryCacheEvent } from "./machine"
import { directoryKey, type DirectoryKey } from "./utils"
import type { ServerScope } from "@/runtime/server/scope"
import type { Data } from "@aicraft/client/solid"
import { normalizeAgentList, normalizeProviderList } from "./utils"
import { ProjectState, VcsState } from "../persistence"
type StateSetter<T extends object = State> = ReturnType<typeof createSetStore<T>>

type ChildHandle = {
  /** The fields this store owns: what the server sent for this directory, plus its persisted cache. */
  store: [State, StateSetter]
  setMeta: StateSetter<typeof ProjectState.Type>
}
export function createChildStoreManager(input: {
  scope: ServerScope
  persist: typeof createPersisted
  platform: Platform
  translate: (key: string, vars?: Record<string, string | number>) => string
  data: Data
  global: {
    path: Path
  }
}) {
  // Read only by `dispatch`; no reader tracks the cache, so a reactive memo that accesses a directory never re-runs.
  let cache = createDirectoryCacheState()
  const handles = new Map<DirectoryKey, ChildHandle>()

  function dispatch(event: DirectoryCacheEvent) {
    const result = transitionDirectoryCache(cache, event)
    result.effects.forEach((effect) => {
      if (effect.type === "evict") return handles.delete(effect.key)
      handles.set(effect.key, createHandle(effect.key, effect.directory))
    })
    // Committed after the effects, so a store that failed to build is built again on the next access.
    cache = result.state
  }
  function access(directory: string, pin: boolean) {
    const key = directoryKey(directory)
    if (!key) console.error("No directory provided")
    dispatch({
      type: "accessed",
      key,
      directory,
      pin,
      at: Date.now(),
    })
    const handle = handles.get(key)
    if (!handle) throw new Error(input.translate("error.childStore.storeCreateFailed"))
    return handle
  }

  function createHandle(key: DirectoryKey, directory: string): ChildHandle {
    const vcs = input.persist(
      Persist.serverWorkspace(input.scope, directory, "vcs"),
      VcsState,
      { value: undefined },
      input.platform,
    )
    const vcsStore = vcs[0]
    const meta = input.persist(
      Persist.serverWorkspace(input.scope, directory, "project"),
      ProjectState,
      { value: undefined },
      input.platform,
    )
    const initialMeta = meta[0].value
    // Only what the server sent or the persisted cache holds lives in the store. Everything
    // else is derived from the client's location data when it is read, so it is never a
    // field kept in step by an effect.
    const mutable = createStore<Pick<State, "project" | "projectMeta">>({
      project: "",
      projectMeta: initialMeta,
    })
    const setMutable = createSetStore(mutable)
    const providerReady = () =>
      input.data.location.provider.list({ directory }) !== undefined &&
      input.data.location.model.list({ directory }) !== undefined
    const provider = () => {
      const list = input.data.location.provider.list({ directory })
      const model = input.data.location.model.list({ directory })
      if (!list || !model)
        return {
          all: new Map(),
          connected: [],
          default: {},
        }
      return normalizeProviderList(list, model)
    }
    const path = () => {
      const location = input.data.location.info({ directory })
      return {
        state: "",
        config: "",
        worktree: location?.project.directory ?? "",
        directory: location?.directory ?? directory,
        home: input.global.path.home,
      }
    }
    const agent = () => normalizeAgentList(input.data.location.agent.list({ directory }) ?? [])
    const command = () => input.data.location.command.list({ directory }) ?? []
    const reference = () => input.data.location.reference.list({ directory }) ?? []
    const mcpReady = () => input.data.location.mcp.server.list({ directory }) !== undefined
    const mcpResource = () =>
      Object.fromEntries(
        (input.data.location.mcp.resource.list({ directory }) ?? []).map((resource) => [
          `${resource.server}:${resource.uri}`,
          resource,
        ]),
      )
    const vcsView = () => {
      const info = input.data.location.vcs.info({ directory })
      if (!info) return vcsStore.value
      return {
        branch: info.branch.current,
        default_branch: info.branch.default,
      }
    }

    // The whole view a caller reads, assembled from the store and the derived reads above.
    const view = (): State => ({
      ...mutable.getState(),
      provider_ready: providerReady(),
      provider: provider(),
      config: {},
      path: path(),
      agent: agent(),
      command: command(),
      reference: reference(),
      mcp_ready: mcpReady(),
      mcp_resource: mcpResource(),
      vcs: vcsView(),
    })
    const child: [State, StateSetter] = [
      new Proxy({} as State, {
        get: (_, key) => view()[key as keyof State],
        has: (_, key) => key in view(),
        ownKeys: () => Reflect.ownKeys(view()),
        getOwnPropertyDescriptor: (_, key) => ({
          value: view()[key as keyof State],
          enumerable: true,
          configurable: true,
        }),
      }),
      ((...args: unknown[]) => {
        setMutable(...(args as [keyof Pick<State, "project" | "projectMeta">]))
      }) as StateSetter,
    ]
    const onPersistedInit = (init: Promise<string | null> | string | null, run: () => void) => {
      if (!(init instanceof Promise)) return
      void init.then(() => {
        if (handles.get(key)?.store !== child) return
        run()
      })
    }
    // `vcs` is derived from the client's own data, falling back to the persisted cache, so
    // there is nothing to copy in when the cache loads.
    onPersistedInit(meta[2], () => {
      if (mutable.getState().projectMeta !== initialMeta) return
      setMutable("projectMeta", meta[0].value)
    })
    return {
      store: child,
      setMeta: meta[1],
    }
  }
  function child(directory: string) {
    return access(directory, true).store
  }
  function projectMeta(directory: string, patch: ProjectMeta) {
    const handle = access(directory, false)
    const previous = handle.store[0].projectMeta ?? {}
    const icon = patch.icon
      ? {
          ...previous.icon,
          ...patch.icon,
        }
      : previous.icon
    const commands = patch.commands
      ? {
          ...previous.commands,
          ...patch.commands,
        }
      : previous.commands

    // Callers send a patch, so a field they left out stays as it was instead of being cleared.
    const next: ProjectMeta = {
      ...previous,
      icon,
      commands,
    }
    if (patch.name !== undefined) next.name = patch.name
    handle.setMeta("value", next)
    handle.store[1]("projectMeta", next)
  }
  return {
    child,
    projectMeta,
  }
}
