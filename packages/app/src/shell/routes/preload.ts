/** @jsxImportSource react */
import { lazy } from "react"
/**
 * Every screen the app can open is one lazy chunk. Which chunk a route needs is decided here so an entry point can
 * warm it before the user commits: a click that also has to fetch and compile a page lands later than one that does
 * not, and under the dev server that gap is the page's whole module graph.
 *
 * The dynamic import shares the module cache with the route's own `lazy()`, so warming never loads a chunk twice.
 */
const loadFile = () =>
  import("@aicraft/session-ui/file").then((module) => ({
    default: module.File,
  }))
export const File = lazy(loadFile)
const loadDraftRoute = () =>
  import("@/new-session/route").then((module) => ({
    default: module.DraftRoute,
  }))
export const DraftRoute = lazy(loadDraftRoute)
const loadSettingsScreen = () =>
  import("@/settings/shell").then((module) => ({
    default: module.SettingsScreen,
  }))
export const SettingsScreen = lazy(loadSettingsScreen)
const loadKnowledgeScreen = () =>
  import("@/knowledge/route").then((module) => ({
    default: module.KnowledgeScreen,
  }))
export const KnowledgeScreen = lazy(loadKnowledgeScreen)
const loadExploreScreen = () =>
  import("@/explore/route").then((module) => ({
    default: module.ExploreScreen,
  }))
export const ExploreScreen = lazy(loadExploreScreen)
const loadScheduledScreen = () =>
  import("@/scheduled/route").then((module) => ({
    default: module.ScheduledScreen,
  }))
export const ScheduledScreen = lazy(loadScheduledScreen)
const loadInboxScreen = () =>
  import("@/inbox/route").then((module) => ({
    default: module.InboxScreen,
  }))
export const InboxScreen = lazy(loadInboxScreen)
const loadPluginSurfaceScreen = () =>
  import("@/shell/routes/plugin-surface").then((module) => ({
    default: module.PluginSurfaceScreen,
  }))
export const PluginSurfaceScreen = lazy(loadPluginSurfaceScreen)
const loadSessionRoute = () => Promise.all([import("@/session/route"), loadFile()]).then(([module]) => module)
const loadTargetSessionRouteContent = () =>
  loadSessionRoute().then((module) => ({
    default: module.TargetSessionRouteContent,
  }))
export const TargetSessionRouteContent = lazy(loadTargetSessionRouteContent)

/** Warm the chunk behind `url`; navigating there later renders instead of waiting for the download. */
export function preloadRoute(url: string) {
  const pathname = url.split(/[?#]/, 1)[0]
  if (pathname === "/new-session") return loadDraftRoute().then(() => undefined)
  if (pathname === "/settings") return loadSettingsScreen().then(() => undefined)
  if (pathname === "/knowledge") return loadKnowledgeScreen().then(() => undefined)
  if (pathname === "/explore" || pathname.startsWith("/explore/")) return loadExploreScreen().then(() => undefined)
  if (pathname === "/scheduled") return loadScheduledScreen().then(() => undefined)
  if (pathname === "/inbox") return loadInboxScreen().then(() => undefined)
  if (/^\/plugins\/[^/]+\/[^/]+$/.test(pathname)) return loadPluginSurfaceScreen().then(() => undefined)
  if (/^\/server\/[^/]+\/session\/[^/]+$/.test(pathname))
    return loadTargetSessionRouteContent().then(() => undefined)
  return Promise.resolve()
}

/**
 * Warm a list of routes one chunk at a time. Fanned out in parallel they compete with the work the window is already
 * doing — the first paint, the session list, the plugin bundles — which all matter sooner than a page the user has
 * not asked for yet. A chunk that fails to load is skipped: that route still loads it when it renders, and the rest
 * of the list keeps its warm-up.
 */
export function preloadRoutes(paths: readonly string[]) {
  return paths.reduce((chain, path) => chain.then(() => preloadRoute(path).catch(() => undefined)), Promise.resolve())
}
