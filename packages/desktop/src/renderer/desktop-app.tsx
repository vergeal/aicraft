/** @jsxImportSource react */
import { clsx } from "clsx"
import { useState, type ReactNode } from "react"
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
import { Suspense, lazy, useEffect, useMemo, useRef, type ComponentType } from "react"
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
export function DesktopApp(props: { api: ElectronAPI; version: string }) {
  const windowState = {
    id: props.api.getWindowID(),
    version: props.version,
  }
  const initialUrl = getLastActiveUrl(windowState.id)
  const url = new URL(initialUrl, "http://localhost")
  const platform = createDesktopPlatform(props.api, windowState)
  const startup = createStartupDriver({
    api: props.api,
    platform,
    initialUrl,
    route: currentRoute(url.pathname, url.search),
    // The window was created with the answers the shell gate needs; only a fresh install, which has no
    // onboarding decision yet, asks over IPC and waits for the port.
    firstLaunch: props.api.getWindowBootstrap().firstLaunchPending,
  })
  // The router and the shell are components, so their identity has to outlive a render: a component declared here
  // is a new type on every render, and React would unmount and remount the whole window under it. The shell's
  // unmount cleanup reports a tripped boundary, which dispatched back into the driver and looped.
  const router = useMemo(() => {
    const Router = (routerProps: { children?: ReactNode }) => (
      <DesktopMemoryRouter {...routerProps} windowID={windowState.id} />
    )
    return Router
  }, [windowState.id])
  return (
    <PlatformProvider value={platform}>
      <AppBaseProviders
        locale={selectStartupLocale(startup.state())}
        onNativeTranslations={(bundle) => void props.api.setNativeTranslations(bundle).catch(() => undefined)}
        onThemeApplied={(mode, scheme) => {
          void props.api.setTitlebar({
            mode,
            scheme,
          })
          startup.dispatch({
            type: "theme.applied",
          })
        }}
      >
        <DesktopShell
          api={props.api}
          startup={startup}
          initialUrl={initialUrl}
          router={router}
        />
        {selectOverlayMounted(startup.state()) && (
          <div
            data-component="startup-overlay"
            className={clsx("fixed inset-0 z-[100] transition-opacity duration-300 ease-out", {
              "pointer-events-none opacity-0": selectOverlayFading(startup.state()),
            })}
            onTransitionEnd={(event) => {
              if (event.target !== event.currentTarget) return
              startup.dispatch({
                type: "overlay.transition-ended",
              })
            }}
          >
            <LoadingSplash
              firstLaunch={selectFirstLaunchSplash(startup.state())}
              deep={selectSplashDeep(startup.state())}
              platform={platform}
              drawingPaused={selectDrawingPaused(startup.state())}
              onDrawStart={() =>
                startup.dispatch({
                  type: "drawing.started",
                })
              }
              onDrawEnd={() =>
                startup.dispatch({
                  type: "drawing.ended",
                })
              }
            />
          </div>
        )}
      </AppBaseProviders>
    </PlatformProvider>
  )
}

function DesktopShell(props: {
  api: ElectronAPI
  startup: ReturnType<typeof createStartupDriver>
  initialUrl: string
  router: ComponentType<{ children?: ReactNode }>
}) {
  const startup = props.startup
  const initialUrl = props.initialUrl
  const router = props.router
  const pluginServers = usePluginServers()
  // A startup failure is thrown during render so the error boundary above catches it.
  const failure = selectStartupFailure(startup.state())
  // `ready` turns true after the first render, so this has to re-run on it; an empty dependency list reported a
  // still-unready gate once and the interface never mounted.
  const serversReady = pluginServers.ready
  useEffect(() => {
    if (serversReady)
      startup.dispatch({
        type: "plugin-servers.ready",
      })
  }, [serversReady])

  // The shell only unmounts before the window when the error boundary above it catches an error.
  useEffect(() => {
    return () =>
      startup.dispatch({
        type: "boundary.tripped",
      })
  }, [])
  // Derived on every render: the sidecar arrives after the first one, and a memo with no dependencies froze the
  // interface on the "connect a server" screen forever.
  const sidecarData = selectSidecar(startup.state())
  const activeSidecar = sidecarData ? sidecarHttp(sidecarData) : undefined

  // One connection for the window's lifetime: the server SDK follows its `http` to a new origin in place.
  const sidecarServer: ServerConnection.Sidecar = {
    type: "sidecar",
    variant: "base",
    get http() {
      return activeSidecar ?? offline
    },
    reconnect: createSidecarResolver({
      api: props.api,
      current: () => selectSidecar(startup.state()),
      update: (data) =>
        startup.dispatch({
          type: "sidecar.changed",
          data,
        }),
    }),
  }
  const servers = useMemo(
    (): ServerConnection.Any[] => [...(activeSidecar ? [sidecarServer] : []), ...pluginServers.list],
    [activeSidecar, pluginServers.list],
  )
  return (
    <>
      {failure && (() => {
        throw failure.error
      })()}
      {selectInterfaceMounted(startup.state()) && (
        <AppInterface servers={servers} router={router}>
          <>
            <DesktopStartupReady dispatch={startup.dispatch} />
            <DesktopFirstLaunchOnboarding
              api={props.api}
              initialUrl={initialUrl}
              pending={selectFirstLaunch(startup.state())}
              dispatch={startup.dispatch}
            />
            <DesktopEffects api={props.api} />
          </>
          <Suspense fallback={null}>{activeSidecar && <MigrationStatus server={activeSidecar} />}</Suspense>
        </AppInterface>
      )}
    </>
  )
}
/** Runs the window's startup machine for the owner's lifetime: its requests to main, its preloads and its timer. */
function createStartupDriver(input: {
  readonly api: ElectronAPI
  readonly platform: Platform
  readonly initialUrl: string
  readonly route: LayoutRoute
  readonly firstLaunch: boolean | undefined
}) {
  const initial = createStartupState({
    initialUrl: input.initialUrl,
    route: input.route,
    firstLaunch: input.firstLaunch,
    preview: import.meta.env.AICRAFT_TEST_ONBOARDING,
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  })
  const [current, setState] = useState(initial.state)
  // Transitions read the newest state, not the one this render closed over: the effects' promises, the timer and the
  // IPC subscription all survive renders, and a stale snapshot would revert what already arrived.
  const latest = useRef(current)
  latest.current = current
  // `state` stays a reader because every caller treats it as one (`startup.state()`).
  const state = () => current
  // The initial effects belong to the first render alone: running them on every render re-issues the locale and
  // first-launch queries, whose answers dispatch again, and the driver never settles.
  const started = useRef(initial)
  // The running phase timer; there is at most one.
  const timers = new Set<ReturnType<typeof setTimeout>>()
  // Events a transition's own state change raises (the app interface mounting) wait behind its effects.
  const queue: StartupEvent[] = []
  const drain = () => {
    const event = queue[0]
    if (!event) return
    const next = transitionStartup(latest.current, event)
    latest.current = next.state
    setState(next.state)
    next.effects.forEach(run)
    queue.shift()
    drain()
  }
  const dispatch = (event: StartupEvent) => {
    queue.push(event)
    if (queue.length === 1) drain()
  }
  const run = (effect: StartupEffect) => {
    if (effect.type === "check-first-launch")
      return void input.api.isFirstLaunchOnboardingPending().then(
        (pending) =>
          dispatch({
            type: "first-launch.settled",
            pending,
          }),
        (error) => {
          console.error("[desktop-onboarding] first launch check failed", error)
          dispatch({
            type: "first-launch.settled",
            pending: false,
          })
        },
      )

    // A failed locale preload falls back to English; the language provider still hydrates from the store.
    if (effect.type === "preload-locale")
      return void preloadStoredLocale(input.platform).then(
        (locale) =>
          dispatch({
            type: "locale.settled",
            locale,
          }),
        () =>
          dispatch({
            type: "locale.settled",
            locale: undefined,
          }),
      )
    if (effect.type === "await-sidecar")
      return void input.api.awaitInitialization().then(
        (data) =>
          dispatch({
            type: "sidecar.ready",
            data,
          }),
        (error) =>
          dispatch({
            type: "startup.failed",
            error: localServerStartupError(error),
          }),
      )

    // A route that fails to preload loads again when it renders.
    // The draft page is what the first "new session" opens, and the development server compiles its module graph on
    // the first request. Start that compile during boot, not when the user clicks and the window bar has already
    // repainted. It runs beside the route being restored and does not gate the reveal.
    if (effect.type === "preload-route") {
      void preloadRoute("/new-session")
      return void preloadRoute(effect.url).then(
        () =>
          dispatch({
            type: "route.preloaded",
          }),
        () =>
          dispatch({
            type: "route.preloaded",
          }),
      )
    }
    if (effect.type === "notify-theme-ready") return void input.api.themeReady().catch(() => undefined)
    timers.forEach(clearTimeout)
    timers.clear()
    if (effect.type === "start-timer")
      timers.add(
        setTimeout(
          () =>
            dispatch({
              type: `${effect.timer}.timed-out`,
            }),
          effect.timeoutMs,
        ),
      )
  }
  useEffect(() => {
    return input.api.onSidecarChanged((data) =>
      dispatch({
        type: "sidecar.changed",
        data,
      }),
    )
  }, [])
  useEffect(() => {
    return () =>
      dispatch({
        type: "disposed",
      })
  }, [])
  useEffect(() => {
    started.current.effects.forEach(run)
    // The effects run once, for the instance this hook owns; `run` and the queue are rebuilt every render.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return {
    state,
    dispatch,
  }
}
function DesktopStartupReady(props: { dispatch: (event: StartupEvent) => void }) {
  const tabs = useTabs()
  const route = useCurrentRoute()
  // Derived on every render, so the effect depends on the route's contents rather than on the object.
  const routeKey = JSON.stringify(route)
  useEffect(() => {
    props.dispatch({
      type: "route.changed",
      route,
    })
  }, [routeKey])
  useEffect(() => {
    // `ready` and `infoReady` are live getters on the persisted stores, not React state: they turn true
    // asynchronously and nothing re-runs this effect when they do. Solid re-ran it because reading them tracked.
    // Wait for each stored value, and also check now in case it was already applied before this effect ran.
    let cancelled = false
    const settle = () => {
      if (cancelled || !tabs.ready() || !tabs.infoReady()) return
      props.dispatch({
        type: "tabs.ready",
      })
    }
    settle()
    // `allSettled`, not `all`: a read that fails still settles the store (`init.failed` sets `ready`), and a rejected
    // promise must not leave the splash covering the window forever.
    void Promise.allSettled([tabs.ready.promise, tabs.infoReady.promise]).then(settle)
    return () => {
      cancelled = true
    }
  }, [])
  return null
}
function DesktopEffects(props: { api: ElectronAPI }) {
  const command = useCommand()
  bindDesktopMenu((id) => command.trigger(id))
  const theme = useTheme()
  useEffect(() => {
    theme.themeId()
    theme.mode()
    const background = getComputedStyle(document.documentElement).getPropertyValue("--background-base").trim()
    if (background) void props.api.setBackgroundColor(background)
  }, [])
  return null
}
