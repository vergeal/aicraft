/** @jsxImportSource react */
import { useEffect, useMemo } from "react"
import { useData } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useServerSDK } from "@/runtime/server/client"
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
      directory: location().directory,
    })
  const model = useMemo(() => {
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
  }, [])
  return Object.assign(model, {
    ready: () => documents() !== undefined,
  })
}
