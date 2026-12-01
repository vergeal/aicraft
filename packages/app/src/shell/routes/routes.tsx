/** @jsxImportSource react */
import { Outlet, Route, Routes, useParams } from "react-router"
import { Suspense, lazy } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { Home } from "@/home/route"
import { ServerProvider } from "@/runtime/server/current"
import { DialogHost } from "@aicraft/ui/context/dialog"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { isServerUnauthorized } from "@/runtime/server/health-machine"
import { SessionPanelFrame, SessionRouteFrame } from "@/session/session-frame"
import { ServerSignedOutPanel } from "@/session/server-unavailable-panel"
import { LayoutProvider } from "@/shell/state/layout"
import { SettingsSurfaceProvider } from "@/settings/surface"
import Shell from "@/shell/shell"
import { routeServerKey } from "./session"
import { PluginAttachment } from "@/runtime/plugin/root"
import {
  DraftRoute,
  ExploreScreen,
  InboxScreen,
  KnowledgeScreen,
  PluginSurfaceScreen,
  ScheduledScreen,
  SettingsScreen,
  TargetSessionRouteContent,
} from "./preload"
const ConnectServerScreen = lazy(() =>
  import("@/servers/connect/screen").then((module) => ({
    default: module.ConnectServerScreen,
  })),
)

// The dev server and Beta only. Both are fixed at build time, so other builds, prod included, drop the import and never
// contain the lab, its stories or knobs. Beta loads it as its own chunk, only when /components opens.
const ComponentsLab =
  import.meta.env.DEV || import.meta.env.VITE_AICRAFT_CHANNEL === "beta"
    ? lazy(() => import("@/components-lab/lab"))
    : undefined
export function AppRoutes() {
  // `Routes` owns the matching: a bare `<Route>` rendered on its own throws, which is what blanked the whole window.
  return (
    <Routes>
      <Route element={<AppLayout />}>
      <Route path="/" element={<Home />} />
      <Route path="/settings" element={<SettingsScreen />} />
      <Route path="/knowledge" element={<KnowledgeScreen />} />
      <Route path="/explore" element={<ExploreScreen />} />
      <Route path="/explore/:section" element={<ExploreScreen />} />
      <Route path="/explore/:section/:id" element={<ExploreScreen />} />
      <Route path="/scheduled" element={<ScheduledScreen />} />
      <Route path="/inbox" element={<InboxScreen />} />
      <Route path="/plugins/:plugin/:surface" element={<PluginSurfaceScreen />} />
      <Route
        path="/server/:serverKey/session/:id"
        element={(
          <SessionRouteFrame>
            <Suspense
              fallback={
                <div className="flex min-h-0 flex-1 ps-0 pe-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]">
                  <SessionPanelFrame raised />
                </div>
              }
            >
              <TargetServerRoute>
                <TargetSessionRouteContent />
              </TargetServerRoute>
            </Suspense>
          </SessionRouteFrame>
        )}
      />
      <Route path="/new-session" element={<DraftRoute />} />
      {ComponentsLab && <Route path="/components" element={<ComponentsLab />} />}
      </Route>
    </Routes>
  )
}
function TargetServerRoute(props: ParentProps) {
  const params = useParams<{
    serverKey: string
  }>()
  const global = useGlobal()

  // Read the entry during render: freezing it on the first render kept a session on the server it was first opened
  // against. A fresh identity from the registry only re-renders the provider below; the context key is unchanged, so
  // the cached timelines survive.
  const connection = global.servers.list().find(
    (item) => ServerConnection.key(item) === routeServerKey(params.serverKey),
  )
  return (
    connection && (
      <ServerProvider
        conn={connection}
        signedOut={
          <div className="flex min-h-0 flex-1 ps-0 pe-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]">
            <SessionPanelFrame raised>
              <ServerSignedOutPanel conn={connection} />
            </SessionPanelFrame>
          </div>
        }
      >
        {props.children}
      </ServerProvider>
    )
  )
}
function AppLayout() {
  const servers = useServers()
  const global = useGlobal()

  // A lone server that rejects our credentials (e.g. the web app before pairing) has nothing else to show.
  const signedOut = () => {
    const only = servers.list.length === 1 ? servers.list[0] : undefined
    if (only?.type !== "http") return
    return isServerUnauthorized(global.servers.health[ServerConnection.key(only)]) ? only : undefined
  }
  return servers.list.length > 0 && !signedOut() ? (
    <LayoutProvider>
      <SettingsSurfaceProvider>
        <PluginAttachment>
          {/* React Router renders the matched child route here; Solid's router passed it as `children`. */}
          {/* Inside the global, tabs and settings providers, so a dialog opened from a page reads them. */}
          <DialogHost>
            <Shell>
              <Outlet />
            </Shell>
          </DialogHost>
        </PluginAttachment>
      </SettingsSurfaceProvider>
    </LayoutProvider>
  ) : (
    <ConnectServerScreen url={signedOut()?.http.url} />
  )
}
