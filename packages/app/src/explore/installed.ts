/** @jsxImportSource react */
import type { PluginInfo, SkillInfo } from "@aicraft/client/promise"
import { createSimpleContext } from "@aicraft/ui/context"
import { useEffect, useRef, useState } from "react"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useLayout } from "@/shell/state/layout"
export type ExploreStatusKind = "offline" | "loading" | "error" | "ready"
type PluginList = {
  plugins: PluginInfo[]
  loading: boolean
  error: unknown
}

/**
 * One project's installed plugins and skills. The navigation column lists them, the pane shows the selected one's
 * details and the catalog to install from, so both read this instead of fetching the same server twice.
 */
export function createExploreInstalled() {
  const servers = useServers()
  const global = useGlobal()
  const layout = useLayout()
  const conn = servers.list[0]
  const ctx = conn ? global.serverCtx(ServerConnection.key(conn)) : undefined
  const active = layout.route.type === "explore"
  const connected = ctx?.sdk.connection.status() === "connected"

  // Explore works on one project. The Home selection names it while it has a directory; a restored selection can
  // carry only a server, so fall back to the server's last used project instead of the empty default directory,
  // which would read an empty skill list.
  const directory = (() => {
    const selected = layout.home.selection.directory
    if (selected) return selected
    return (
      ctx?.data.location.default().directory ??
      ctx?.projects.last()?.worktree ??
      ctx?.projects.used()[0]?.worktree ??
      ""
    )
  })()

  // The list is only needed on Explore, so opening it fetches once per visit instead of at app start.
  const [pluginList, setPluginList] = useState<PluginList>({
    plugins: [],
    loading: false,
    error: undefined,
  })

  // `refresh` is called from event handlers and from the event subscriptions below, which outlive the
  // render that registered them, so the read goes through a ref.
  const [refreshing, setRefreshing] = useState(0)
  const fetchPlugins = useRef(async () => {})
  fetchPlugins.current = async () => {
    if (!ctx) return
    setPluginList((current) => ({ ...current, loading: true, error: undefined }))
    try {
      const result = await ctx.sdk.api.plugin.list()
      setPluginList({ plugins: result.data, loading: false, error: undefined })
    } catch (error) {
      setPluginList({ plugins: [], loading: false, error })
    }
  }
  useEffect(() => {
    if (!active || !connected) return
    void fetchPlugins.current()
  }, [active, connected, ctx, refreshing])

  // Built-in plugins are server parts with nothing to manage, so only the ones that declare display metadata (a
  // user-facing capability bundle) are listed. Every installed plugin is listed, including one installed globally:
  // the user asked to see what is available here, and a global plugin is available to this project too.
  const plugins = pluginList.plugins.filter((plugin) => {
    // A built-in plugin is a server part with nothing to manage here, unless it declares display metadata and
    // therefore wants to appear as a capability bundle.
    if (plugin.source.type === "builtin") return plugin.display !== undefined

    // A plugin that failed to load contributes nothing and cannot be used. The server removes the bundles it
    // installed itself; anything left failed here (a configured source, a timeout) stays out of the browser too.
    if (plugin.state.status === "failed") return false
    return true
  })

  // Installing a plugin rewrites the config and then installs the package; refresh when either lands.
  useEffect(() => {
    if (!ctx) return
    const offConfig = ctx.sdk.event.on("config.updated", () => void fetchPlugins.current())
    const offPlugin = ctx.sdk.event.on("plugin.updated", () => void fetchPlugins.current())
    return () => {
      offConfig()
      offPlugin()
    }
  }, [ctx])
  const skillList = active
    ? ctx?.data.location.skill.list({
        directory,
      })
    : undefined
  const skills: readonly SkillInfo[] = skillList ?? []
  const pluginStatus = (): ExploreStatusKind => {
    if (!connected) return "offline"
    if (pluginList.loading && plugins.length === 0) return "loading"
    if (pluginList.error) return "error"
    return "ready"
  }
  const pluginError = () =>
    pluginList.error instanceof Error
      ? pluginList.error.message
      : pluginList.error
        ? String(pluginList.error)
        : undefined
  return {
    directory,
    plugins,
    pluginStatus,
    pluginError,
    refetchPlugins: () => setRefreshing((count) => count + 1),
    skills,
    /** False until the server reports a skill list for this directory, so the column can wait instead of flashing empty. */
    skillsLoaded: skillList !== undefined,
  }
}
export const { use: useExploreInstalled, provider: ExploreInstalledProvider } = createSimpleContext({
  name: "ExploreInstalled",
  gate: false,
  init: () => createExploreInstalled(),
})
