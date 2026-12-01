/** @jsxImportSource react */
import { ServerConnection, useCurrentRoute, useGlobal, useServers, useTabs } from "@aicraft/app/desktop"
import { useEffect, useRef } from "react"
import type { ElectronAPI } from "../api-types"
import type { StartupEvent } from "../startup/machine"

export type DesktopFirstLaunchOnboardingProps = {
  api: ElectronAPI
  initialUrl: string
  /** Whether this window runs the first-launch flow at all, read from the startup state. */
  pending: boolean
  dispatch: (event: StartupEvent) => void
}

/**
 * Runs the first-launch onboarding exactly once, when the window boots into an empty home.
 *
 * The flow reads the tab, server and route state that the app populates *after* this mounts, so subscribing on mount
 * and reading `pending` from the first render (what the empty dependency list did) could evaluate against an empty
 * store and decide there was nothing to onboard. It keeps its own "already ran" latch instead, and the decision is
 * made from the values read at the moment it runs.
 */
export function DesktopFirstLaunchOnboarding(props: DesktopFirstLaunchOnboardingProps) {
  const server = useServers()
  const global = useGlobal()
  const tabs = useTabs()
  const route = useCurrentRoute()
  const ran = useRef(false)
  const dispatch = props.dispatch
  const pending = props.pending
  const api = props.api
  const initialUrl = props.initialUrl

  useEffect(() => {
    if (!pending || ran.current) return
    ran.current = true
    void runFirstLaunchOnboarding({
      api,
      initialUrl,
      server,
      global,
      tabs,
      route: () => route,
    }).then(
      () => dispatch({ type: "onboarding.settled" }),
      (error) => dispatch({ type: "startup.failed", error }),
    )
  }, [pending, api, initialUrl, server, global, tabs, route, dispatch])
  return null
}

async function runFirstLaunchOnboarding(input: {
  api: ElectronAPI
  initialUrl: string
  server: ReturnType<typeof useServers>
  global: ReturnType<typeof useGlobal>
  tabs: ReturnType<typeof useTabs>
  route: () => ReturnType<typeof useCurrentRoute>
}) {
  const { api, initialUrl, server, global, tabs } = input
  await Promise.all([tabs.ready.promise, tabs.recentReady.promise].map((p) => p ?? Promise.resolve()))
  const shouldTrigger =
    initialUrl === "/" && input.route().type === "home" && tabs.store.length === 0 && server.list.every(ServerConnection.builtin)
  console.info("[desktop-onboarding] first launch onboarding evaluated", {
    pending: true,
    shouldTrigger,
    initialUrl,
    tabs: tabs.store.length,
    servers: server.list.map(ServerConnection.key),
  })
  const directory = await api.finishFirstLaunchOnboarding(shouldTrigger)
  if (!shouldTrigger || !directory) return
  console.info("[desktop-onboarding] starting first launch draft", {
    directory,
  })
  const sidecar = ServerConnection.Key.make("sidecar")
  const ctx = global.serverCtx(sidecar)
  if (ctx) {
    // Load the initial provider/model state before the draft transition exposes the composer.
    await Promise.all([
      ctx.projects.add(directory),
      ctx.data.location.provider.sync({
        directory,
      }),
      ctx.data.location.model.sync({
        directory,
      }),
    ])
  }
  tabs.select(
    await tabs.newDraft({
      server: sidecar,
      directory,
    }),
  )
}
