/** @jsxImportSource react */
import { abort } from "@aicraft/util/abort"
import { JSX, createContext, useContext, useEffect, useRef, useState } from "react"
import { Accessor, ParentProps } from "@aicraft/ui/react"
import { createStore, type Store } from "@aicraft/ui/state"
import { useStore } from "@aicraft/ui/state/react"
import { createSetStore as nativeSetStore } from "@/runtime/persistence/set-store"
import { liveStore } from "@/runtime/persistence/live-store"
import { ErrorBoundary } from "@aicraft/ui/react"
import { liveAccessor, PluginContext, type Bridge, type Entry } from "@aicraft/aix/gui/host"
import type { BuiltinCatalog, BuiltinContext } from "@aicraft/aix/gui/builtin"
import { Predicate } from "effect"
import { useDialog } from "@aicraft/ui/context/dialog"
import { pluralCategory, resolveTemplate } from "@aicraft/ui/context/i18n"
import {
  LinkHandler,
  type BaseContext,
  type Cleanup,
  type Context,
  type Contract,
  type DialogHandle,
  type Dialogs,
  type Link,
  type Links,
  type Live,
  type Messages,
  type Persisted,
  type PluginOptions,
  type Registry,
  type SelectOptions,
  type Ipc,
  type IpcClient,
  type IpcSpec,
  type SessionRef,
  type SetupContext,
  type Token,
} from "@aicraft/aix/gui"
import { Aicraft, type AicraftClient } from "@aicraft/client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import {
  createPluginDialogState,
  transitionPluginDialog,
  type PluginDialogEffect,
  type PluginDialogEvent,
} from "./dialog-machine"
import { PluginAlertDialog, PluginConfirmDialog, PluginPromptDialog, PluginSelectDialog } from "./dialogs"
import { selectDisabled, selectHostReady, selectInstalled, selectMainFailed, selectServersReady } from "./machine"
import {
  createPluginHostState,
  selectPluginDefinitions,
  selectPluginFailure,
  selectPluginInstance,
  selectPluginInstances,
  selectPluginSettled,
  selectPluginStatus,
  transitionPluginHost,
  type PluginHostEffect,
  type PluginHostEvent,
  type PluginSetup,
} from "./instance-machine"
import { createStartupGate } from "./startup"
import { createSessionStore, whenLoaded } from "./stores"

type Contribution = {
  key: string
  registry: string
  plugin: string
  value: Accessor<unknown>
}

export type Item<T> = {
  readonly key: string
  readonly plugin: string
  readonly value: T
}

/**
 * The context the host builds: every `Setup<D>` of the definition receives it, and contributions read it as `Context`.
 * It has the members only built-ins use, which `builtinContext` reads.
 */
type InstanceContext = SetupContext<Entry> & BuiltinContext

/**
 * One plugin instance's lifetime, as React can express it.
 *
 * Solid gave every plugin an owner that owned its setup, its effects and every
 * scope under it, and ended them all when the plugin went away. React has no
 * owner tree: the instance keeps a set of cleanups instead, `register` adds to
 * it, and `dispose` runs them in reverse. Contributions read the plugin's
 * context from here, since a component outside the plugin's tree cannot reach
 * the provider.
 */
/** One instance whose setup waits to run, announced by the machine and run by `PluginSetupHost`. */
type PendingSetup = {
  readonly id: string
  readonly attempt: number
  readonly setup: PluginSetup
  readonly instance: Instance
}

type InstanceScope = {
  context: Context
  dispose: () => void
}

type Instance = {
  definition: Entry
  context: InstanceContext
  /** What the instance's contributions read as their plugin context, and what its lifetime ends. */
  root: InstanceScope
  dispose: () => void
  /** Runs `fn` when the instance goes away, as a cleanup a setup returns. */
  own(fn: Cleanup): Cleanup
  /** Opens the declared stores. Settles once the global stores have loaded. */
  prepare(): Promise<readonly void[]>
  /** Starts loading the declared session stores for a mounted session. */
  preload(session: SessionRef): void
  /** Loads the plugin's own catalog for the app's language and re-renders what reads it. */
  follow(locale: string): void
}

/** What a plugin's GUI reads of its plugin: its options, and the client of the server that runs it, read each time. */
export type PluginInput = {
  readonly options: PluginOptions
  readonly client: () => AicraftClient | undefined
}

/** The APIs a window context exposes as properties. */
type HostApis = Omit<BuiltinContext, keyof BaseContext | "provide" | "use" | "main">

/**
 * Creates one HostApi for a plugin instance, on the instance's first read of it. `register` withdraws what it is
 * given with the caller's owner, else with the plugin. `builtin` is true for a plugin that ships with the app.
 */
type HostApiFactory<T> = (
  plugin: string,
  owner: InstanceScope,
  context: Context,
  register: (fn: Cleanup) => Cleanup,
  builtin: boolean,
) => T

/** The HostApis a window provides, by context property. The host itself provides `links` and `dialogs`. */
export type HostApiFactories = {
  readonly [K in Exclude<keyof HostApis, "links" | "dialogs">]: HostApiFactory<HostApis[K]>
}

type Absent = Exclude<
  Live<never>,
  {
    readonly status: "active"
  }
>

type HostState = {
  entries: Record<string, Contribution[] | undefined>
  contracts: Record<string, number | undefined>
}

// How long a plugin may load its window entry and global stores before it fails.
const activationTimeout = 30_000

type Stores = Record<string, Persisted<object> | ((session: SessionRef) => Persisted<object>)>

const pending: Absent = {
  status: "pending",
}

const inactive = {
  disabled: {
    status: "inactive",
    reason: "disabled",
  },
  failed: {
    status: "inactive",
    reason: "failed",
  },
} as const satisfies Record<string, Absent>

const HostContext = createContext<ReturnType<typeof createHost> | undefined>(undefined)

export function usePluginHost() {
  const host = useContext(HostContext)

  if (!host) throw new Error("Plugin host is unavailable")

  return host
}

/**
 * A registry's contributions, re-read whenever one joins or leaves.
 *
 * `host.items` reads the store at the moment it is called and subscribes to nothing, which is right for module-level
 * code and wrong for a component that renders what it returns. This is the same read through a subscription, so it has
 * to be a hook at the call site rather than a method on `host`.
 */
export function usePluginItems<T>(registry: Registry<T>) {
  const host = usePluginHost()
  useStore(host.stateStore, (current) => current.entries[registry.id])

  return host.items(registry)
}

type HostInput = {
  definitions: Accessor<readonly Entry[]>
  /** The plugins that stay off. Omitted with a bridge, whose plugin manager holds the user's settings. */
  disabled?: Accessor<ReadonlySet<string>>
  /** Main's side of a desktop window: its plugin manager lists the plugins and their enable settings. */
  bridge?: Bridge
  /** The ids of the plugins that ship with the app, which always run. */
  builtins?: ReadonlySet<string>
  /** Startup also waits for the servers plugins contribute (`PluginServersProvider`). */
  servers?: boolean
  apis: HostApiFactories
  /**
   * Runs `run` once the app interface has mounted, behind the HostApis writes made before it, or now when it has.
   * Returns a cancel for a run that still waits.
   */
  whenMounted: (run: () => void) => () => void
  /** The renderer client of an Ipc while it is available; omitted where there is no main process. */
  ipc?: (token: Ipc) => IpcClient<IpcSpec> | undefined
  /** What a plugin's GUI reads of its plugin: its options, and the client of the server that runs it. */
  plugin?: (id: string) => PluginInput | undefined
  /** How many times an Ipc became available. Reactive. */
  generation?: (token: Ipc) => number
  /** Main did not answer the window's subscribe to an Ipc. Reactive. */
  ipcFailed?: (token: Ipc) => boolean
  /**
   * Calls `listener` whenever an Ipc's availability may have changed, and returns a
   * function that stops calling it. A plugin call that waits on its main entry
   * subscribes here instead of polling.
   */
  watch?: (listener: () => void) => void
  /** Stops calling a listener registered with `watch`. */
  unwatch?: (listener: () => void) => void
}

export function PluginHostProvider(props: ParentProps<HostInput>) {
  const host = createHost(props)

  return (
    <HostContext.Provider value={host}>
      {host.setupHosts().map((pending) => (
        <PluginContext.Provider key={`${pending.id}/${pending.attempt}`} value={pending.instance.context}>
          <PluginSetupHost pending={pending} settle={host.settleSetup} />
        </PluginContext.Provider>
      ))}
      {props.children}
    </HostContext.Provider>
  )
}

function createHost(input: HostInput) {
  const language = useLanguage()

  // Setup runs once and keeps the i18n it was created with. A non-English dictionary loads asynchronously, so a
  // plugin created before it landed would answer the app's shared keys (`common.*`) in English forever. `ctx.t`
  // therefore reads the language live instead of capturing this render's copy.
  const languageRef = useRef(language)
  useEffect(() => {
    languageRef.current = language
  }, [language])

  // Everything below that outlives a render lives in one container: Solid's component body ran once, so these were
  // module-lifetime values by accident; React runs it on every render, which would empty the contribution table on
  // each one. The machine's state stays in `useState` because a transition must re-render its readers.
  const owned = useRef<{
    provided: Map<string, { live: Live<unknown> & { readonly status: "active" } }>
    generations: Map<string, number>
    stateStore: Store<HostState>
    state: HostState & Store<HostState>
    setState: ReturnType<typeof nativeSetStore<HostState>>
    queue: PluginHostEvent<Instance>[]
    timers: Map<string, ReturnType<typeof setTimeout>>
    sequence: { value: number }
    providers: Map<string, string | undefined>
    caches: Map<string, Map<string, Item<unknown>>>
    instances: Map<string, Instance>
  } | undefined>(undefined)

  if (!owned.current) {
    const stateStore = createStore<HostState>({
      entries: {},
      contracts: {},
    })

    owned.current = {
      provided: new Map(),
      generations: new Map(),
      stateStore,
      state: liveStore(stateStore),
      setState: nativeSetStore(stateStore),
      queue: [],
      timers: new Map(),
      sequence: {
        value: 0,
      },
      providers: new Map(),
      caches: new Map(),
      instances: new Map(),
    }
  }

  const resources = owned.current
  const { provided, generations, state, setState, queue, timers, sequence, providers } = resources

  // Instances and definitions are plain values, not store proxies, so the state machine
  // reads them by identity. A transition replaces the state whole.
  const [machine, setMachine] = useState(() => createPluginHostState<Instance>())
  // Bumped when a plugin's catalog reloads for a new language, since contributions read `ctx.t` without subscribing.
  const [, setCatalogVersion] = useState(0)
  // The ref is the authority the queue transitions from, and only `drain` advances it. Assigning `machine` here on
  // every render instead rolled it back whenever React rendered between a transition and its `setMachine`, so the next
  // reconcile started from a stale state, rebuilt every entry, and re-rendered without end.
  const machineRef = useRef(machine)
  // The instances whose setup is waiting to run in a component. A setup is a plugin's component body and needs a real
  // render context, so the machine hands it here instead of calling it during a transition.
  const [starting, setStarting] = useState<readonly PendingSetup[]>([])

  const all = input.definitions

  // The definitions the host starts with (the built-ins) hold the gate; plugins that join later never do.
  const startup = createStartupGate({
    bridge: input.bridge,
    plugins: all().flatMap((definition) => (definition.windowEntry ? [definition.id] : [])),
    servers: input.servers ?? false,
  })

  // Undefined while startup waits for the enable settings: nothing activates before then. Re-read every render,
  // because main pushes the enable settings and the startup gate resolves later; caching the first read froze
  // both, so a plugin the user turned off kept running and one they turned on never started.
  const disabled =
    input.disabled?.() ??
    selectDisabled(
      startup.state,
      all().map((definition) => definition.id),
      input.builtins ?? new Set<string>(),
    )

  const providerOf = (id: string) => {
    const current = providers.get(id)

    if (current) return current

    // Tracked while unresolved: a plugin that joins later resolves its readers.
    const definitions = all()
    const found = definitions.find((definition) => owns(definition.id, id))

    if (found) providers.set(id, found.id)

    return found?.id
  }

  // Why a token has no active provider. Main-side providers report through the installed list.
  const absent = (id: string, main: boolean): Absent => {
    const plugin = providerOf(id)

    if (!plugin) return inactive.disabled

    if (main) {
      if (disabled?.has(plugin)) return inactive.disabled

      return selectMainFailed(startup.state, plugin) ? inactive.failed : pending
    }

    const status = selectPluginStatus(machine, plugin)

    if (status === "disabled") return inactive.disabled

    if (status === "failed") return inactive.failed

    // A renderer provider that is up but does not provide the token (e.g. on this platform) is not coming.
    if (status === "active") return inactive.disabled

    return pending
  }

  const contractLive = (token: Contract<unknown>): Live<unknown> => {
    void state.contracts[token.id]

    return provided.get(token.id)?.live ?? absent(token.id, false)
  }

  // Reuses each item object while its value is unchanged so keyed renders do not remount.
  // The cache lives per registry for the host's lifetime; each read walks the current
  // entries, so a contribution that joins or leaves shows up on the next render.
  const caches = resources.caches

  const items = <T,>(registry: Registry<T>) => {
    const id = registry.id
    const cache = caches.get(id) ?? new Map<string, Item<unknown>>()
    caches.set(id, cache)

    const next = (state.entries[id] ?? []).flatMap((entry) => {
      const value = entry.value()

      if (value === undefined) return []
      const previous = cache.get(entry.key)

      if (previous && Object.is(previous.value, value)) return [previous]
      const item = { key: entry.key, plugin: entry.plugin, value }
      cache.set(entry.key, item)

      return [item]
    })

    if (cache.size > next.length) {
      const live = new Set(next.map((item) => item.key))
      cache.forEach((_, key) => {
        if (!live.has(key)) cache.delete(key)
      })
    }

    // SAFETY: only `add` stores entries, under the id of the typed registry it was given, so this registry's items
    // are T.
    return next as readonly Item<T>[]
  }

  const list = <T,>(registry: Registry<T>) => items(registry).map((item) => item.value)

  const pickLinkHandler = (link: Link) =>
    list(LinkHandler)
      .filter((item) => item.match(link))
      .reduce<LinkHandler | undefined>(
        (best, item) => (!best || (item.priority ?? 0) > (best.priority ?? 0) ? item : best),
        undefined,
      )

  const links: Links = {
    open(link) {
      const handler = (() => pickLinkHandler(link))()

      if (!handler) return false
      handler.open(link)

      return true
    },
    // Markdown asks from inside its render effect; untracked so a session or screen switch never reruns it.
    exists: (link) => (() => pickLinkHandler(link)?.exists?.(link) ?? false)(),
  }

  const dialog = useDialog()

  const factories = {
    ...input.apis,
    links: () => links,
    // Bound to the instance that asked, so an older async call after a disable or reload opens and closes nothing.
    dialogs: (plugin, _, context, register): Dialogs => {
      // `ended` runs when the dialog closes, however it closes, and when it can no longer open.
      const open = (
        render: (dialog: DialogHandle) => JSX.Element,
        options?: {
          readonly replace?: boolean
        },
        ended?: () => void,
      ): DialogHandle => {
        const id = `plugin:${plugin}:${sequence.value++}`
        // This open alone: once it aborts, a deferred open neither mounts nor replaces another dialog.
        const opening = new AbortController()

        const edge = {
          state: createPluginDialogState(),
          cancel: () => {},
          release: () => {},
        }

        // Events an effect raises synchronously (the interface already mounted, the stack closing) wait behind it.
        const queue: PluginDialogEvent[] = []

        const dispatch = (event: PluginDialogEvent) => {
          queue.push(event)

          if (queue.length === 1) drain()
        }

        const drain = () => {
          const event = queue[0]

          if (!event) return
          const next = transitionPluginDialog(edge.state, event)
          edge.state = next.state
          next.effects.forEach(run)
          queue.shift()
          drain()
        }

        // Each handle names its own dialog, so it never closes one another plugin or instance opened.
        const handle = {
          close: () =>
            dispatch({
              type: "close",
            }),
        }

        const run = (effect: PluginDialogEffect) => {
          // Closes this dialog, not whichever is on top, when the plugin or the scope that opened it goes away.
          if (effect.type === "register") return void (edge.release = register(handle.close))

          // A dialog opened before the app interface mounts, as during setup, shows after its first render: never
          // behind the startup screen, and never before a route that focuses itself as it mounts.
          if (effect.type === "wait")
            return void (edge.cancel = input.whenMounted(() =>
              dispatch({
                type: "mounted",
              }),
            ))

          if (effect.type === "cancel") return edge.cancel()

          if (effect.type === "release") return void edge.release()

          if (effect.type === "abort") return abort(opening)

          if (effect.type === "close") return dialog.close(id)

          if (effect.type === "ended") return ended?.()
          void dialog[options?.replace ? "show" : "push"](
            () => {
              // The dialog's root disposes when it closes, another dialog replaces it, or the stack goes away.
              useEffect(() => {
                return () =>
                  dispatch({
                    type: "dismissed",
                  })
              }, [])

              return (
                <ErrorBoundary
                  fallback={(error) => {
                    useEffect(() => {
                      handle.close()
                      fail(plugin, error)
                    }, [])

                    return null
                  }}
                >
                  <PluginContext.Provider value={context}>{(() => render(handle))()}</PluginContext.Provider>
                </ErrorBoundary>
              )
            },
            // Escape, a click outside, a replacing dialog, or an open the stack dropped.
            () =>
              dispatch({
                type: "dismissed",
              }),
            id,
            // The stack mounts in a later transition. Its handle, its owner or the plugin ending before then keeps
            // it closed.
            AbortSignal.any([opening.signal, context.signal]),
          )
        }

        dispatch({
          type: "open",
          aborted: context.signal.aborted,
        })

        return handle
      }

      // Settles with the content's answer, or with `fallback` once the dialog ends without one. The stack's close
      // callback runs before `ConfirmDialog` invokes its action callback, so the fallback waits a microtask: an
      // answer given in the same call stack must win over the dismissal its own closing raised.
      const ask = <T,>(fallback: T, content: (answer: (value: T) => void) => JSX.Element) =>
        new Promise<T>((resolve) => {
          let answered = false
          open(
            (handle) =>
              content((value) => {
                answered = true
                resolve(value)
                handle.close()
              }),
            undefined,
            () => {
              Promise.resolve().then(() => {
                if (!answered) resolve(fallback)
              })
            },
          )
        })

      return {
        open: (render, options) => open(render, options),
        active: () => !!dialog.active,
        confirm: (options) => ask(false, (answer) => <PluginConfirmDialog options={options} done={answer} />),
        alert: (options) =>
          ask(undefined, (answer) => <PluginAlertDialog options={options} done={() => answer(undefined)} />),
        prompt: (options) =>
          ask<string | undefined>(undefined, (answer) => <PluginPromptDialog options={options} done={answer} />),
        select: <T,>(options: SelectOptions<T>) =>
          ask<T | undefined>(undefined, (answer) => <PluginSelectDialog options={options} done={answer} />),
      }
    },
  } satisfies { readonly [K in keyof HostApis]: HostApiFactory<HostApis[K]> }

  const dispatch = (event: PluginHostEvent<Instance>) => {
    queue.push(event)

    if (queue.length === 1) drain()
  }

  const drain = () => {
    const event = queue[0]

    if (!event) return
    // The newest machine, not the one this render closed over: effects resolve after the render that started
    // them, and a stale state would drop everything that arrived in between.
    const next = transitionPluginHost(machineRef.current, event)
    machineRef.current = next.state

    // A reader of the state or an effect that throws must not stop the queue or skip the other effects. Promise.try
    // runs each synchronously and keeps its throw to itself.
    void Promise.try(() => setMachine(next.state)).catch((cause: unknown) => console.error("[plugin] host", cause))
    next.effects.forEach(
      (effect) => void Promise.try(() => run(effect)).catch((cause: unknown) => crashed(effect, cause)),
    )
    queue.shift()
    drain()
  }

  // An effect of a running attempt that throws fails that attempt; any other is only logged.
  const crashed = (effect: PluginHostEffect<Instance>, cause: unknown) => {
    if ("attempt" in effect)
      return dispatch({
        type: "failed",
        id: effect.id,
        attempt: effect.attempt,
        cause,
      })
    console.error(`[plugin] ${"id" in effect ? effect.id : effect.instance.definition.id}`, cause)
  }

  const run = (effect: PluginHostEffect<Instance>) => {
    if (effect.type === "load")
      // The current language's catalog loads with the entry, so the first render is already translated.
      return void Promise.all([
        Promise.try(effect.load),
        // A catalog is keyed by the app's locale codes (`zh`, `zht`), not by the Intl tag the plugins format with.
        Promise.try(() => loadMessages(effect.definition.i18n, language.locale)),
      ]).then(
        ([module, messages]) =>
          dispatch({
            type: "loaded",
            id: effect.id,
            attempt: effect.attempt,
            setup: module.default,
            messages,
          }),
        (cause: unknown) =>
          dispatch({
            type: "failed",
            id: effect.id,
            attempt: effect.attempt,
            cause,
          }),
      )

    if (effect.type === "create") {
      // An instance's lifetime is the set of cleanups it registered. Setup may throw;
      // it is caught here so a broken plugin fails alone instead of reaching the
      // app's error boundary.
      const cleanups = new Set<Cleanup>()
      let disposed = false

      const dispose = () => {
        if (disposed) return
        disposed = true
        Array.from(cleanups).reverse().forEach((cleanup) => {
          void Promise.try(cleanup).catch((cause: unknown) => console.error(`[plugin] ${effect.id}`, cause))
        })
        cleanups.clear()
      }

      // SAFETY: the root scope starts without a context because `createInstance` needs it to build one; the next
      // statement fills it before any contribution can render and read it.
      const root: InstanceScope = {
        context: undefined as never,
        dispose,
      }

      try {
        const instance = createInstance(effect.definition, dispose, root, effect.messages)

        // Contributions render outside the plugin's tree, so they read its context from
        // this scope instead of a provider.
        root.context = instance.context
        dispatch({
          type: "created",
          id: effect.id,
          attempt: effect.attempt,
          instance,
          setup: effect.setup,
        })
      } catch (cause) {
        dispose()
        dispatch({
          type: "failed",
          id: effect.id,
          attempt: effect.attempt,
          cause,
        })
      }

      return
    }

    if (effect.type === "prepare")
      // Global stores load in their storage namespace's one read before setup, so setup reads them as plain values.
      return void Promise.try(effect.instance.prepare).then(
        () =>
          dispatch({
            type: "prepared",
            id: effect.id,
            attempt: effect.attempt,
          }),
        (cause: unknown) =>
          dispatch({
            type: "failed",
            id: effect.id,
            attempt: effect.attempt,
            cause,
          }),
      )

    if (effect.type === "start") return start(effect)

    if (effect.type === "dispose") return effect.instance.dispose()

    if (effect.type === "timer.start") {
      clearTimeout(timers.get(effect.id))
      timers.set(
        effect.id,
        setTimeout(
          () =>
            dispatch({
              type: "timeout",
              id: effect.id,
              attempt: effect.attempt,
            }),
          activationTimeout,
        ),
      )

      return
    }

    if (effect.type === "timer.stop") {
      clearTimeout(timers.get(effect.id))
      timers.delete(effect.id)

      return
    }

    if (effect.type === "forget")
      return providers.forEach((plugin, token) => {
        if (plugin === effect.id) providers.delete(token)
      })
    console.error(`[plugin] ${effect.id}`, effect.cause)
  }

  // Setup is a plugin's own component body, so it runs while a component renders: plugins call `useEffect`,
  // `useState` and the SDK's `createKeyed`/`createLatest` in it, and React rejects those anywhere else. The machine
  // only announces that the instance is ready, and `PluginSetupHost` below renders the setup inside the plugin's
  // tree and reports back through `started` or `failed`.
  const start = (
    effect: Extract<
      PluginHostEffect<Instance>,
      {
        type: "start"
      }
    >,
  ) =>
    setStarting((current) => [
      ...current,
      {
        id: effect.id,
        attempt: effect.attempt,
        setup: effect.setup,
        instance: effect.instance,
      },
    ])

  /** Runs one announced setup on mount, in the plugin's tree, and reports its outcome. */
  const settleSetup = (pending: PendingSetup, cause: unknown) => {
    setStarting((current) => current.filter((item) => !(item.id === pending.id && item.attempt === pending.attempt)))
    dispatch(
      cause === undefined
        ? { type: "started", id: pending.id, attempt: pending.attempt }
        : { type: "failed", id: pending.id, attempt: pending.attempt, cause },
    )
  }

  const createInstance = (definition: Entry, dispose: () => void, root: InstanceScope, initial: Messages): Instance => {
    const plugin = definition.id
    const controller = new AbortController()
    const cleanups = new Set<Cleanup>()
    // The plugin's own catalog, loaded for the language it started in. `ctx.t` reads it as a plain function with
    // nothing to subscribe to, so a language change loads the catalog again and re-renders the host, which is what
    // makes the contributions reading it paint the new language.
    let catalog: Messages = initial
    const messages = () => catalog

    const follow = (locale: string) =>
      void loadMessages(definition.i18n, locale).then(
        (next) => {
          if (controller.signal.aborted || next === catalog) return
          catalog = next
          setCatalogVersion((version) => version + 1)
        },
        () => undefined,
      )

    // Promise.try runs the cleanup synchronously and isolates a throw from the others.
    const release = (fn: Cleanup) =>
      void Promise.try(fn).catch((cause: unknown) => console.error(`[plugin] ${plugin}`, cause))

    const own = (fn: Cleanup): Cleanup => {
      // Work that outlives the plugin, e.g. a promise callback, is released as soon as it registers.
      if (controller.signal.aborted) {
        release(fn)

        return () => {}
      }

      const cleanup = () => {
        if (cleanups.delete(cleanup)) return fn()
      }

      cleanups.add(cleanup)

      return cleanup
    }

    // Registrations made through this API belong to the instance. A contribution that renders inside a scope
    // that already ended is not a host concern: it holds the cleanup it was given, and the scope's own unmount
    // disposes it.
    const late = () => controller.signal.aborted

    // Every registration belongs to the plugin instance: there is no per-registration
    // owner to tie it to, and a contribution that goes away holds the cleanup it was
    // given.
    const register = (fn: Cleanup): Cleanup => {
      if (late()) {
        release(fn)

        return () => {}
      }

      return own(fn)
    }

    const clients = new Map<
      string,
      {
        client: IpcClient<IpcSpec>
        live: Live<unknown>
      }
    >()

    // One accessor per token, and one Live object per transition, so readers re-run only when the provider changes.
    const ipcLive = (token: Ipc): Live<unknown> => {
      if (!input.ipc) return inactive.disabled
      const client = input.ipc(token)

      if (!client) {
        const reason = absent(token.id, true)

        // A provider that may still start, but whose subscribe failed, is not coming until main provides it again.
        return reason === pending && input.ipcFailed?.(token) ? inactive.failed : reason
      }

      const generation = input.generation?.(token) ?? 1
      const cached = clients.get(token.id)

      if (cached?.client === client && cached.live.status === "active" && cached.live.generation === generation)
        return cached.live

      const value = Object.assign({}, client, {
        on: (name: string, listener: Parameters<typeof client.on>[1]) => register(client.on(name, listener)),
      })

      const live = {
        status: "active",
        value,
        generation,
      } as const

      clients.set(token.id, {
        client,
        live,
      })

      return live
    }

    const lives = new Map<string, Accessor<Live<unknown>>>()

    const liveOf = (token: Token) => {
      const existing = lives.get(token.id)

      if (existing) return existing
      const read = liveAccessor(token.kind === "contract" ? () => contractLive(token) : () => ipcLive(token))
      lives.set(token.id, read)

      return read
    }

    const mains = new Map<string, IpcClient<IpcSpec>>()

    // The client of the plugin's own Ipc: calls wait while its main entry starts and reject once it cannot answer.
    const mainClient = (token: Ipc): IpcClient<IpcSpec> => {
      if (!owns(plugin, token.id)) throw new Error(`${plugin} calls only its own main entry, not Ipc "${token.id}"`)
      const existing = mains.get(token.id)

      if (existing) return existing

      // SAFETY: an Ipc's active value is the client `ipcLive` builds for it.
      const read = liveOf(token) as Accessor<Live<IpcClient<IpcSpec>>>
      const unavailable = (reason: string) => new Error(`Ipc "${token.id}" is unavailable: ${reason}`)

      // The client, once main provides it. A call waits while the Ipc is pending and
      // settles on the next host notification or with the plugin's lifetime.
      const ready = (): Promise<IpcClient<IpcSpec>> => {
        // A client kept past the plugin's instance never reaches main again, even while main still provides.
        if (controller.signal.aborted) return Promise.reject(unavailable("the plugin went away"))
        const current = read()

        if (current.status === "active") return Promise.resolve(current.value)

        if (current.status === "inactive") return Promise.reject(unavailable(current.reason))

        return new Promise((resolve, reject) => {
          const stop = () => {
            controller.signal.removeEventListener("abort", aborted)
            input.unwatch?.(wake)
          }

          const aborted = () => {
            stop()
            reject(unavailable("the plugin went away"))
          }

          const wake = () => {
            const live = read()

            if (live.status === "pending") return
            stop()

            if (live.status === "active") resolve(live.value)
            else reject(unavailable(live.reason))
          }

          controller.signal.addEventListener("abort", aborted)
          input.watch?.(wake)
        })
      }

      const methods = Object.fromEntries(
        Object.keys(token.spec.methods).map((name) => [
          name,
          (...args: readonly unknown[]) =>
            ready().then((client) => {
              const method = Predicate.hasProperty(client, name) ? client[name] : undefined

              if (!isMethod(method)) throw unavailable(`no method "${name}"`)

              return method(...args)
            }),
        ]),
      )

      const client = Object.assign(methods, {
        state() {
          const live = read()

          return live.status === "active" ? live.value.state() : undefined
        },
        on(name: string, listener: Parameters<IpcClient<IpcSpec>["on"]>[1]) {
          // Follows the main entry across restarts: each active client gets the listener,
          // and a change detaches it from the client it was attached to.
          let detach: (() => void) | undefined

          const attach = () => {
            detach?.()
            detach = undefined
            const live = read()

            if (live.status === "active") detach = live.value.on(name, listener)
          }

          attach()
          const unwatch = () => attach()
          input.watch?.(unwatch)

          return register(() => {
            input.unwatch?.(unwatch)
            detach?.()
          })
        },
      })

      // SAFETY: `methods` has one function per method of the token's spec, as `IpcClient` types it.
      const typed = client as IpcClient<IpcSpec>
      mains.set(token.id, typed)

      return typed
    }

    const stores: Stores = {}
    const gui = input.plugin?.(plugin)

    const context = {
      id: plugin,
      options: gui?.options ?? {},
      get client() {
        return gui?.client() ?? unavailableClient()
      },
      signal: controller.signal,
      add<T>(registry: Registry<T>, item: T | (() => T | undefined)) {
        if (late()) return () => {}

        // A function item is the SDK's reactive form: registries read it on every render,
        // so a plugin's own subscription drives the value.
        // SAFETY: the SDK registers a read function where a registry takes a value.
        // oxlint-disable-next-line anti-slop/no-runtime-typeof -- see SAFETY above
        const read = typeof item === "function" ? (item as () => T | undefined) : () => item
        const key = `${plugin}/${++sequence.value}`
        setState("entries", registry.id, (entries = []) => [
          ...entries,
          {
            key,
            registry: registry.id,
            plugin,
            value: read ?? (() => undefined),
          },
        ])

        return register(() =>
          setState("entries", registry.id, (entries: Contribution[] = []) => entries.filter((entry) => entry.key !== key)),
        )
      },
      list,
      provide<T>(token: Contract<T> | Ipc, impl: T) {
        if (token.kind === "ipc") throw new Error("Ipcs are provided by a plugin's main entry")

        if (!owns(plugin, token.id)) throw new Error(`${plugin} provides only its own contracts, not "${token.id}"`)

        if (late()) return () => {}

        const generation = (generations.get(token.id) ?? 0) + 1
        generations.set(token.id, generation)

        const entry = {
          live: {
            status: "active",
            value: impl,
            generation,
          } as const,
        }

        provided.set(token.id, entry)
        setState("contracts", token.id, (version = 0) => version + 1)

        return register(() => {
          if (provided.get(token.id) !== entry) return
          provided.delete(token.id)
          setState("contracts", token.id, (version = 0) => version + 1)
        })
      },
      use: liveOf,
      main: mainClient,
      stores,
      t(key: string, params?: Record<string, string | number | boolean>) {
        const template = messages()[key]

        if (template !== undefined) return resolveTemplate(template, params)

        const live = languageRef.current

        // SAFETY: a key the plugin's catalog lacks is one of the app's shared keys, such as `common.*`.
        return live.t(key as Parameters<typeof live.t>[0], params)
      },
      plural(key: string, count: number, params?: Record<string, string | number | boolean>) {
        const live = languageRef.current
        const current = messages()
        const template = current[`${key}.${pluralCategory(live.intl, count)}`] ?? current[`${key}.other`]

        if (template !== undefined)
          return resolveTemplate(template, {
            ...params,
            count,
          })

        // SAFETY: a key the plugin's catalog lacks is one of the app's shared keys, such as `common.*`.
        return live.plural(key as Parameters<typeof live.plural>[0], count, params)
      },
    }

    // Each HostApi is created on the instance's first read of it.
    const created = new Map<string, HostApis[keyof HostApis]>()
    Object.defineProperties(
      context,
      Object.fromEntries(
        Object.entries(factories).map(([name, create]) => [
          name,
          {
            enumerable: true,
            get() {
              if (!created.has(name)) created.set(name, create(plugin, root, typed, register, !gui))

              return created.get(name)
            },
          },
        ]),
      ),
    )

    // SAFETY: one implementation serves `Context` and every `SetupContext`: the declarations' records are built from
    // the definition, and every HostApi is a getter defined above.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
    const typed = context as unknown as InstanceContext
    const sessions: ReturnType<typeof createSessionStore<object>>[] = []

    return {
      definition,
      context: typed,
      root,
      own,
      prepare() {
        const storage = typed.storage

        const loaded = windowStores(definition).flatMap(([name, declaration]) => {
          const options = {
            schema: declaration.schema,
            initial: declaration.initial,
            from: declaration.builtinFrom ?? declaration.from,
          }

          if (declaration.scope === "global") {
            const handle = storage.store(name, {
              ...options,
              scope: "global",
            })

            stores[name] = handle

            return [whenLoaded(handle)]
          }

          const store = createSessionStore({
            open: (session) =>
              storage.store(name, {
                ...options,
                scope: {
                  session,
                },
              }),
            sessions: typed.sessions,
          })

          stores[name] = store.get
          sessions.push(store)

          return []
        })

        if (sessions.length > 0) own(() => sessions.forEach((store) => store.dispose()))

        return Promise.all(loaded)
      },
      preload: (session) => sessions.forEach((store) => store.get(session)),
      follow,
      dispose() {
        abort(controller)
        // One batch: every contribution and contract of the plugin disappears in the same frame.
        ;(() => {
          Array.from(cleanups).reverse().forEach(release)
          cleanups.clear()
          Object.entries(state.entries).forEach(([registry, entries]) => {
            if (!entries?.some((entry) => entry.plugin === plugin)) return
            setState("entries", registry, (list: Contribution[] = []) => list.filter((entry) => entry.plugin !== plugin))
          })
        })()

        // A throwing onCleanup in the plugin's root must not stop the host disposing the rest.
        release(dispose)
      },
    }
  }

  // A contribution that fails to render renders nothing; the plugin and its other contributions stay.
  const fail = (id: string, cause: unknown) =>
    dispatch({
      type: "render.failed",
      id,
      cause,
    })

  // Reconciles as an effect, never during render: a transition ends in `setMachine`, and updating state while a
  // component renders is what "Too many re-renders" reports. `definitions` is read at that moment rather than listed
  // as a dependency, because the host receives it as a getter whose identity never changes and comparing it would
  // miss a list the app replaced. `disabled` is a fresh set each render, which is what runs this every time;
  // `reconcile` compares first and returns the same state when nothing changed, so a repeated pass costs one walk and
  // re-renders nothing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    dispatch({
      type: "reconcile",
      definitions: all(),
      disabled: disabled,
    })
  }, [disabled])

  // A plugin's own catalog loads once, when its instance starts. Switching the language therefore reloads it for
  // every live instance; `machineRef` holds the newest state, including instances created since this render.
  useEffect(() => {
    selectPluginInstances(machineRef.current).forEach((instance) => instance.follow(language.locale))
  }, [language.locale])

  // Tells the startup gate as each plugin it waits for settles.
  useEffect(() => {
    const gate = startup.state

    if (gate.status !== "activating") return
    const current = machine
    gate.pending.forEach((id) => {
      if (selectPluginSettled(current, id))
        startup.dispatch({
          type: "plugin.settled",
          id,
        })
    })
  }, [machine])
  useEffect(() => {
    return () =>
      dispatch({
        type: "disposed",
      })
  }, [])

  return {
    state,
    /**
     * The store behind `state`: the entries and contracts readers subscribe to.
     *
     * `state` reads live but never subscribes, which is right for a caller reading at a moment in time. A component
     * that renders what it reads subscribes with `useStore(host.stateStore, …)` through `usePluginItems` below.
     */
    stateStore: resources.stateStore,
    /**
     * The setups waiting to run. `PluginHostProvider` renders each one so its hooks belong to a component; the host
     * only announces an instance here.
     */
    setupHosts: () => starting,
    /** Reports a setup that ran, so the machine moves the instance on. */
    settleSetup,
    // Derived during render, not memoized: the startup gate resolves after the first render, and a value frozen at
    // the enclosure would leave the interface waiting on a gate that already opened.
    /** The app interface renders. Once open it stays open, so enabling or reloading a plugin never unmounts it. */
    ready: selectHostReady(startup.state),
    /** The contributed servers are known too, which the desktop app waits for. */
    serversReady: selectServersReady(startup.state),
    /** The plugins main lists; empty on the web and until main answers. */
    installed: selectInstalled(startup.state),
    /** A plugin's main entry cannot answer. Reactive. */
    mainFailed: (id: string) => selectMainFailed(startup.state, id),
    /** Reports what the startup gate waits for. */
    gate: startup.dispatch,
    list,
    items,
    links,
    definitions: () => selectPluginDefinitions(machine, all()),
    /** Undefined while the plugin waits for the enable settings. Reactive. */
    status: (id: string) => selectPluginStatus(machine, id),
    /** The plugin's last error, while it failed or a contribution of its running instance did. Reactive. */
    failure: (id: string) => selectPluginFailure(machine, id),
    context: (id: string): Context | undefined => selectPluginInstance(machine, id)?.context,
    fail,
    /** Starts loading every active plugin's declared session stores for a session that mounts. */
    preload(session: SessionRef) {
      selectPluginInstances(machine).forEach((instance) => instance.preload(session))
    },
    /** `next` replaces the definition, e.g. after a development hot update. */
    reload: (id: string, next?: Entry) =>
      dispatch({
        type: "reload",
        id,
        next,
      }),
  }
}

/**
 * Runs one plugin's setup, which is that plugin's component body.
 *
 * A setup calls `useEffect`, `useState` and the SDK's own hooks (`createKeyed`, `createLatest`), so it is only valid
 * inside a render. Rendering it as a component, rather than calling it from the host's state machine, is what makes
 * those hooks legal. Module scope, not a declaration in `createHost`: a nested declaration gets a new identity on every
 * render, which would tear the setup down and run it again.
 */
function PluginSetupHost(props: { pending: PendingSetup; settle: (pending: PendingSetup, cause: unknown) => void }) {
  const { pending, settle } = props
  const { id, attempt, setup, instance } = pending
  // Setup is a plugin's own component body: it calls `useEffect`, `useState` and the SDK's `createKeyed`/`createLatest`,
  // so it only legal in a render. The ref keeps it to one run across React's re-invocations of this component.
  const began = useRef(false)
  const failure = useRef<unknown>(undefined)

  if (!began.current) {
    began.current = true

    try {
      // SAFETY: the host context implements the parameter of every `Setup<D>` of this definition.
      const returned = (setup as (ctx: InstanceContext) => Cleanup | void)(instance.context)

      // A returned cleanup runs when the plugin goes away, as server and TUI plugins' do.
      if (Predicate.isFunction(returned)) instance.own(returned)
      else if (Predicate.isPromiseLike(returned)) {
        // Do not await invalid setup, but consume its eventual rejection after the instance is aborted.
        void Promise.resolve(returned).catch((cause: unknown) => console.error(`[plugin] ${id}`, cause))
        failure.current = new Error("Window setup must be synchronous. Start async work with createKeyed or createLatest.")
      }
    } catch (cause) {
      failure.current = cause
    }
  }

  // Reported after the render commits: settling dispatches into the host, and writing to another component's state
  // while this one renders is what React rejects.
  useEffect(() => {
    settle(pending, failure.current)
    // One announcement per instance attempt.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id, attempt])

  return null
}

/** The window's declared stores. */
function windowStores(definition: Entry) {
  return Object.entries(definition.stores ?? {})
}

/** The client `unavailableClient` made, once a plugin first read it. */
type Unavailable = {
  client?: AicraftClient
}

const unavailable: Unavailable = {}

/** The client a plugin reads while the server that runs it is unreachable: every call rejects. */
function unavailableClient() {
  return (unavailable.client ??= Aicraft.make({
    baseUrl: "http://unavailable.invalid/",
    fetch: Object.assign(() => Promise.reject(new Error("The server that runs this plugin is unavailable")), {
      preconnect() {},
    }),
  }))
}

// An Ipc client from the bridge is plain JavaScript; check a method before calling it.
// SAFETY: the method's output schema decodes its reply; the `IpcClient` the plugin holds types it.
// oxlint-disable-next-line anti-slop/no-unknown-returns -- see SAFETY above
function isMethod(value: unknown): value is (...args: readonly unknown[]) => Promise<unknown> {
  return Predicate.isFunction(value)
}

/** Whether a plugin owns a token: its id is the plugin's, or is under it (`<plugin>.<name>`). */
function owns(plugin: string, id: string) {
  return id === plugin || id.startsWith(`${plugin}.`)
}

/** English merged under the locale's messages. A catalog that fails to load leaves English. */
async function loadMessages(catalog: BuiltinCatalog | undefined, locale: string): Promise<Messages> {
  const english = catalog?.en ?? {}
  const source = catalog?.[locale]

  if (!source || locale === "en") return english

  const loaded =
    // SAFETY: a catalog entry is either inline messages or the loader of a locale module, as `BuiltinCatalog` types it.
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- see SAFETY above
    typeof source === "function"
      ? await source().then(
          (module) => module.default,
          () => ({}),
        )
      : source

  return {
    ...english,
    ...loaded,
  }
}
