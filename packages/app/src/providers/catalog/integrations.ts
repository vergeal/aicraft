/** @jsxImportSource react */
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { useEffect } from "react"
import { Accessor } from "@aicraft/ui/react"
export function useIntegrations(directory: Accessor<string | undefined>) {
  const serverSDK = useServerSDK()
  const data = useData()
  useEffect(() => {
    if (serverSDK.connection.status() !== "connected") return
    const value = directory()
    void (async () => {
      const ref = value
        ? {
            directory: value,
          }
        : undefined
      if (!ref) await data.location.syncInfo()
      await data.location.integration.sync(ref ?? data.location.default())
    })().catch(() => undefined)
  }, [])
  const location = () => {
    const value = directory()
    return value
      ? {
          directory: value,
        }
      : undefined
  }
  return {
    ready: () => data.location.integration.list(location()) !== undefined,
    list: () => data.location.integration.list(location()) ?? [],
  }
}
