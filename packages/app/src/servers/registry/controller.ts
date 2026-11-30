/** @jsxImportSource react */
import { useGlobal } from "@/runtime/server/runtime"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useTabs } from "@/shell/tabs/tabs"
import { selectServerHealthRank, type ServerHealth } from "@/runtime/server/health-machine"
import { showToast } from "@/shell/notifications/toast"
import { usePluginServers } from "@/runtime/plugin/servers"
export function sortServerConnections(input: {
  servers: ServerConnection.Any[]
  health: Readonly<Partial<Record<ServerConnection.Key, ServerHealth | undefined>>>
}) {
  const order = new Map(input.servers.map((item, index) => [item, index] as const))
  const rank = (conn: ServerConnection.Any) => selectServerHealthRank(input.health[ServerConnection.key(conn)])
  return input.servers.slice().sort((a, b) => {
    const health = rank(a) - rank(b)
    if (health !== 0) return health
    return (order.get(a) ?? 0) - (order.get(b) ?? 0)
  })
}
export function useServerActionsController() {
  const server = useServers()
  const plugins = usePluginServers()
  const tabs = useTabs()
  const language = useLanguage()
  const remove = async (key: ServerConnection.Key) => {
    try {
      await plugins.entry(key)?.entry.remove?.()
      tabs.removeServer(key)
      server.remove(key)
    } catch (err) {
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }
  return {
    connection: {
      canRemove: server.canRemove,
      remove,
      canHide: (key: ServerConnection.Key) => {
        const conn = server.list.find((item) => ServerConnection.key(item) === key)
        return server.visible.length > 1 && !!conn && ServerConnection.builtin(conn)
      },
      isHidden: (key: ServerConnection.Key) => server.isHidden(key),
      setHidden: (key: ServerConnection.Key, hidden: boolean) => server.setHidden(key, hidden),
    },
  }
}
export type ServerActionsController = ReturnType<typeof useServerActionsController>
export function useServerCollectionController() {
  const server = useServers()
  const global = useGlobal()
  const actions = useServerActionsController()
  // Derived during render. `server.list` is rebuilt on every provider render (it resolves the stored list together
  // with the servers plugins report), so a memo with an empty list would pin the collection to the first render's
  // empty array and no server would ever show up in Settings.
  const items = server.list
  const sorted = sortServerConnections({
    servers: items,
    health: global.servers.health,
  })
  return {
    collection: {
      items: sorted,
      health: () => global.servers.health,
    },
    ...actions,
  }
}
export type ServerCollectionController = ReturnType<typeof useServerCollectionController>
