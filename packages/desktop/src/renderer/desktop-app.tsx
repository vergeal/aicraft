/** @jsxImportSource react */
import { clsx } from "clsx"
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react"
/// <reference path="./env.d.ts" />

// Load the complete preload contract before App's optional browser bridge declaration.
import {
  AppBaseProviders,
  AppInterface,
  currentRoute,
  PlatformProvider,
  preloadRoute,
  ServerConnection,
  useCommand,
  useCurrentRoute,
  usePluginServers,
  useTabs,
  type LayoutRoute,
  type Platform,
} from "@aicraft/app/desktop"
import { useTheme } from "@aicraft/ui/theme/context"
import type { ElectronAPI } from "./api-types"
import { DesktopFirstLaunchOnboarding } from "./onboarding"
import { createDesktopPlatform } from "./platform"
import { bindDesktopMenu } from "./platform/menu"
import { createSidecarResolver, localServerStartupError, sidecarHttp } from "./startup/initialization"
import { preloadStoredLocale } from "./startup/locale"
import {
  createStartupState,
  selectDrawingPaused,
  selectFirstLaunch,
  selectFirstLaunchSplash,
  selectInterfaceMounted,
  selectOverlayFading,
  selectOverlayMounted,
  selectSidecar,
  selectSplashDeep,
  selectStartupFailure,
  selectStartupLocale,
  transitionStartup,
  type StartupEffect,
  type StartupEvent,
  type StartupState,
} from "./startup/machine"
import { LoadingSplash } from "./startup/splash"
import { getLastActiveUrl } from "./window/route-storage"
import { DesktopMemoryRouter } from "./window/router"

const offline = {
  url: "http://127.0.0.1:0",
}

const MigrationStatus = lazy(() =>
  import("./migration-status").then((module) => ({
    default: module.MigrationStatus,
  })),
)

/**
 * The window's shell.
 *
 * Everything the window owns for its whole life is created once and kept: the platform the providers hand to every
 * consumer, the startup driver, and the router component type. Built during render instead, each pass handed
 * `PlatformProvider` a new object and `AppInterface` a new `servers` array, so every provider value changed identity
 * on every render and the whole interface re-rendered behind it.
 */
export function DesktopApp(props: { api: ElectronAPI; version: string }) {
  // Reading the window identity from the preload bridge is a synchronous handshake, not a render input.
  const [windowState] = useState(() => ({
    id: props.api.getWindowID(),
    version: props.version,
  }))
  const [initialUrl] = useState(() => getLastActiveUrl(windowState.id))
  const [platform] = useState(() => createDesktopPlatform(props.api, windowState))
  const startup = useStartupDriver({
    api: props.api,
    platform,
    initialUrl,
    firstLaunch: props.api.getWindowBootstrap().firstLaunchPending,
  })
  // The router and the shell are components, so their identity has to outlive a render: a component declared here
  // is a new type on every render, and React would unmount and remount the whole window under it. The shell's
  // unmount cleanup reports a tripped boundary, which dispatched back into the driver and looped.
  const [router] = useState<ComponentType<{ children?: ReactNode }>>(
    () =>
      function WindowRouter(routerProps: { children?: ReactNode }) {
        return <DesktopMemoryRouter {...routerProps} windowID={windowState.id} />
      },
  )

  const onNativeTranslations = useCallback(
    (bundle: Parameters<NonNullable<Parameters<typeof AppBaseProviders>[0]["onNativeTranslations"]>>[0]) =>
      void props.api.setNativeTranslations(bundle).catch(() => undefined),
    [props.api],
  )
  const onThemeApplied = useCallback(
    (mode: "light" | "dark", scheme: "system" | "light" | "dark") => {
      void props.api.setTitlebar({ mode, scheme })
      startup.dispatch({ type: "theme.applied" })
    },
    [props.api, startup.dispatch],
  )

  const state = startup.state()
  return (
    <PlatformProvider value={platform}>
      <AppBaseProviders
        locale={selectStartupLocale(state)}
        onNativeTranslations={onNativeTranslations}
        onThemeApplied={onThemeApplied}
      >
        <DesktopShell api={props.api} startup={startup} initialUrl={initialUrl} router={router} />
        {selectOverlayMounted(state) && (
          <div
            data-component="startup-overlay"
            className={clsx("fixed inset-0 z-[100] transition-opacity duration-300 ease-out", {
              "pointer-events-none opacity-0": selectOverlayFading(state),
            })}
            onTransitionEnd={(event) => {
              if (event.target !== event.currentTarget) return
              startup.dispatch({ type: "overlay.transition-ended" })
            }}
          >
            <LoadingSplash
              firstLaunch={selectFirstLaunchSplash(state)}
              deep={selectSplashDeep(state)}
              platform={platform}
              drawingPaused={selectDrawingPaused(state)}
              onDrawStart={() => startup.dispatch({ type: "drawing.started" })}
              onDrawEnd={() => startup.dispatch({ type: "drawing.ended" })}
            />
          </div>
        )}
      </AppBaseProviders>
    </PlatformProvider>
  )
}

function DesktopShell(props: {
  api: ElectronAPI
  startup: StartupDriver
  initialUrl: string
  router: ComponentType<{ children?: ReactNode }>
}) {
  const startup = props.startup
  const pluginServers = usePluginServers()
  // A startup failure is thrown during render so the error boundary above catches it.
  const failure = selectStartupFailure(startup.state())
  // `ready` turns true after the first render, so this has to re-run on it; an empty dependency list reported a
  // still-unready gate once and the interface never mounted.
  const serversReady = pluginServers.ready
  const dispatch = startup.dispatch
  useEffect(() => {
    if (serversReady) dispatch({ type: "plugin-servers.ready" })
  }, [serversReady, dispatch])

  // The shell only unmounts before the window when the error boundary above it catches an error.
  useEffect(() => {
    return () => dispatch({ type: "boundary.tripped" })
  }, [dispatch])
  // Derived on every render: the sidecar arrives after the first one, and a memo with no dependencies froze the
  // interface on the "connect a server" screen forever.
  const sidecarData = selectSidecar(startup.state())
  const activeSidecar = sidecarData ? sidecarHttp(sidecarData) : undefined

  // One connection for the window's lifetime: the server SDK follows its `http` to a new origin in place. The sidecar
  // it resolves is read from a ref, so the connection object itself never has to be rebuilt to see a new origin.
  const currentSidecar = useRef(sidecarData)
  currentSidecar.current = sidecarData
  const [sidecarServer] = useState<ServerConnection.Sidecar>(() => ({
    type: "sidecar",
    variant: "base",
    get http() {
      const data = currentSidecar.current
      return data ? sidecarHttp(data) : offline
    },
    reconnect: createSidecarResolver({
      api: props.api,
      current: () => currentSidecar.current,
      update: (data) => dispatch({ type: "sidecar.changed", data }),
    }),
  }))
  const servers = useMemo(
    (): ServerConnection.Any[] => [...(activeSidecar ? [sidecarServer] : []), ...pluginServers.list],
    [activeSidecar, sidecarServer, pluginServers.list],
  )
  return (
    <>
      {failure &&
        (() => {
          throw failure.error
        })()}
      {selectInterfaceMounted(startup.state()) && (
        <AppInterface servers={servers} router={props.router}>
          <>
            <DesktopStartupReady dispatch={startup.dispatch} />
            <DesktopFirstLaunchOnboarding
              api={props.api}
              initialUrl={props.initialUrl}
              pending={selectFirstLaunch(startup.state())}
              dispatch={startup.dispatch}
            />
            <DesktopEffects api={props.api} />
          </>
          <Suspense fallback={null}>{sidecarData && <MigrationStatus server={sidecarData} />}</Suspense>
        </AppInterface>
      )}
    </>
  )
}

export type StartupDriver = {
  /** The newest startup state; read during render, always current. */
  state: () => StartupState
  /** Stable across every render, so effects and IPC subscriptions can hold on to it. */
  dispatch: (event: StartupEvent) => void
}

/**
 * The startup machine's driver.
 *
 * The queue, the pending timers and the phase transitions belong to the window, not to a render. Translated from
 * Solid — where the driver's `let` bindings survived because the component body ran once — the same code rebuilt a
 * new queue and a new `dispatch` closure on every pass, while the effects that had subscribed on mount kept calling
 * the first pair. Two queues then coexisted: an event pushed by the subscription never reached the one draining.
 * This object holds the state instead, and the component only publishes transitions into `setState`.
 */
function useStartupDriver(input: {
  readonly api: ElectronAPI
  readonly platform: Platform
  readonly initialUrl: string
  readonly firstLaunch: boolean | undefined
}): StartupDriver {
  const [published, setPublished] = useState<StartupState | undefined>(undefined)
  const runtimeRef = useRef<StartupRuntime | undefined>(undefined)
  if (!runtimeRef.current) runtimeRef.current = createStartupRuntime(setPublished, input)
  const runtime = runtimeRef.current

  useEffect(() => {
    return runtime.start()
  }, [runtime])

  // The runtime owns the state; publishing it as React state is what re-renders the window on a transition. The very
  // first render runs before any transition, so it reads the runtime's initial state directly.
  return {
    state: () => published ?? runtime.state(),
    dispatch: runtime.dispatch,
  }
}

type StartupRuntime = {
  readonly dispatch: (event: StartupEvent) => void
  readonly state: () => StartupState
  readonly start: () => () => void
}

function createStartupRuntime(
  publish: (state: StartupState) => void,
  input: {
    readonly api: ElectronAPI
    readonly platform: Platform
    readonly initialUrl: string
    readonly firstLaunch: boolean | undefined
  },
): StartupRuntime {
  const url = new URL(input.initialUrl, "http://localhost")
  const initial = createStartupState({
    initialUrl: input.initialUrl,
    route: startupRoute(url.pathname, url.search),
    firstLaunch: input.firstLaunch,
    preview: import.meta.env.AICRAFT_TEST_ONBOARDING,
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  })
  let current = initial.state
  // Events a transition's own state change raises (the app interface mounting) wait behind its effects.
  const queue: StartupEvent[] = []
  // The running phase timer; there is at most one.
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let started = false

  const run = (effect: StartupEffect) => {
    if (effect.type === "check-first-launch")
      return void input.api.isFirstLaunchOnboardingPending().then(
        (pending) => dispatch({ type: "first-launch.settled", pending }),
        (error) => {
          console.error("[desktop-onboarding] first launch check failed", error)
          dispatch({ type: "first-launch.settled", pending: false })
        },
      )

    // A failed locale preload falls back to English; the language provider still hydrates from the store.
    if (effect.type === "preload-locale")
      return void preloadStoredLocale(input.platform).then(
        (locale) => dispatch({ type: "locale.settled", locale }),
        () => dispatch({ type: "locale.settled", locale: undefined }),
      )

    if (effect.type === "await-sidecar")
      return void input.api.awaitInitialization().then(
        (data) => dispatch({ type: "sidecar.ready", data }),
        (error) => dispatch({ type: "startup.failed", error: localServerStartupError(error) }),
      )

    // A route that fails to preload loads again when it renders.
    // The draft page is what the first "new session" opens, and the development server compiles its module graph on
    // the first request. Start that compile during boot, not when the user clicks and the window bar has already
    // repainted. It runs beside the route being restored and does not gate the reveal.
    if (effect.type === "preload-route") {
      void preloadRoute("/new-session")
      return void preloadRoute(effect.url).then(
        () => dispatch({ type: "route.preloaded" }),
        () => dispatch({ type: "route.preloaded" }),
      )
    }

    if (effect.type === "notify-theme-ready") return void input.api.themeReady().catch(() => undefined)

    timers.forEach(clearTimeout)
    timers.clear()
    if (effect.type === "start-timer")
      timers.add(
        setTimeout(() => dispatch({ type: `${effect.timer}.timed-out` }), effect.timeoutMs),
      )
  }

  // A transition's own effects may dispatch synchronously; draining in a loop keeps them in order behind the event
  // that raised them, which is what the queued form read as.
  const drain = () => {
    for (let event = queue.shift(); event; event = queue.shift()) {
      const next = transitionStartup(current, event)
      current = next.state
      publish(next.state)
      next.effects.forEach(run)
    }
  }

  let draining = false
  const dispatch = (event: StartupEvent) => {
    queue.push(event)
    if (draining) return
    draining = true
    try {
      drain()
    } finally {
      draining = false
    }
  }

  const state = () => current

  const start = () => {
    // The initial effects belong to the window's first mount alone: running them again re-issues the locale and
    // first-launch queries, whose answers dispatch again, and the driver never settles.
    if (started) return () => {}
    started = true
    // Subscribed before the initial effects run, so a sidecar that moves while startup is still booting is not lost.
    const stopListening = input.api.onSidecarChanged((data) => dispatch({ type: "sidecar.changed", data }))
    initial.effects.forEach(run)
    return () => {
      stopListening()
      dispatch({ type: "disposed" })
    }
  }

  return {
    dispatch,
    state,
    start,
  }
}

/**
 * The route the window boots into.
 *
 * The remembered URL is untrusted input (see `acceptedLastActiveUrl`), and resolving a session route throws on a
 * server segment it cannot decode. That throw would land during `DesktopApp`'s own render, above every error
 * boundary, and blank the window; a route this process cannot resolve is not worth a dead window, so it falls back
 * to home.
 */
function startupRoute(pathname: string, search: string): LayoutRoute {
  try {
    return currentRoute(pathname, search)
  } catch {
    return currentRoute("/", "")
  }
}

function DesktopStartupReady(props: { dispatch: (event: StartupEvent) => void }) {
  const tabs = useTabs()
  const route = useCurrentRoute()
  // Derived on every render, so the effect depends on the route's contents rather than on the object.
  const routeKey = JSON.stringify(route)
  const dispatch = props.dispatch
  useEffect(() => {
    dispatch({ type: "route.changed", route })
  }, [routeKey, dispatch])
  useEffect(() => {
    // `ready` and `infoReady` are live getters on the persisted stores, not React state: they turn true
    // asynchronously and nothing re-runs this effect when they do. Solid re-ran it because reading them tracked.
    // Wait for each stored value, and also check now in case it was already applied before this effect ran.
    let cancelled = false
    const settle = () => {
      if (cancelled || !tabs.ready() || !tabs.infoReady()) return
      dispatch({ type: "tabs.ready" })
    }
    settle()
    // `allSettled`, not `all`: a read that fails still settles the store (`init.failed` sets `ready`), and a rejected
    // promise must not leave the splash covering the window forever.
    void Promise.allSettled([tabs.ready.promise, tabs.infoReady.promise]).then(settle)
    return () => {
      cancelled = true
    }
  }, [tabs, dispatch])
  return null
}

function DesktopEffects(props: { api: ElectronAPI }) {
  const command = useCommand()
  const theme = useTheme()
  // Bound in an effect, not during render: the menu bridge is one module-level slot, and a render-time write changed it
  // on every pass, including the passes React throws away.
  useEffect(() => bindDesktopMenu((id) => command.trigger(id)), [command])
  const themeId = theme.themeId()
  const mode = theme.mode()
  useEffect(() => {
    const background = getComputedStyle(document.documentElement).getPropertyValue("--background-base").trim()
    if (background) void props.api.setBackgroundColor(background)
  }, [props.api, themeId, mode])
  return null
}
