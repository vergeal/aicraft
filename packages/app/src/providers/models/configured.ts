/** @jsxImportSource react */
import { useEffect } from "react"
import { useData } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useServerSDK } from "@/runtime/server/client"

/**
 * The model the location's config documents configure, and whether they have been read yet.
 *
 * Both are read during render: the documents arrive after mount, so a memoized value would keep the
 * first render's empty answer forever. `ready` lets a caller tell "no model configured" from
 * "config not loaded".
 */
export function useConfiguredModel() {
  const data = useData()
  const location = useWorkspaceLocation()
  const server = useServerSDK()
  const directory = location().directory
  const connectionStatus = server.connection.status()
  useEffect(() => {
    void data.location.config
      .sync({
        directory,
      })
      .catch(() => undefined)
  }, [directory, connectionStatus])
  const documents = () =>
    data.location.config.list({
      directory,
    })
  const current = () => {
    const entry = documents()?.findLast((entry) => entry.type === "document" && entry.info.model !== undefined)
    const model = entry?.type === "document" ? entry.info.model : undefined
    if (!model) return
    if (typeof model !== "string")
      return {
        providerID: model.providerID,
        modelID: model.model,
        variant: model.variant,
      }
    const [providerID, ...parts] = model.split("/")
    return {
      providerID,
      modelID: parts.join("/"),
      variant: undefined,
    }
  }
  return {
    current,
    ready: () => documents() !== undefined,
  }
}
