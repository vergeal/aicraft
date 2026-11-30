/** @jsxImportSource react */
import { useParams } from "react-router"
import { useMemo } from "react"
import { useLayout } from "@/shell/state/layout"
import { SessionRouteKey, SessionStateKey } from "@/runtime/server/scope"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useServerSDK } from "@/runtime/server/client"
import { base64Encode } from "@aicraft/util/encode"
import { ServerConnection } from "@/runtime/server/registry"
import { tabKey, useTabs } from "@/shell/tabs/tabs"
export const useSessionKey = () => {
  const params = useParams()
  const sdk = useWorkspaceLocation()
  const serverSDK = useServerSDK()
  // Both follow the current route; a frozen copy kept the first session's scope and directory.
  const scope = serverSDK.scope
  const directory = base64Encode(sdk().directory)
  const workspaceKey = useMemo(
    () => SessionStateKey.from(scope, SessionRouteKey.fromRoute(directory)),
    [scope, directory],
  )
  const sessionKey = useMemo(
    () => SessionStateKey.from(scope, SessionRouteKey.fromRoute(directory, params.id)),
    [scope, directory],
  )
  return {
    params,
    sessionKey,
    workspaceKey,
  }
}
export const useSessionLayout = () => {
  const layout = useLayout()
  const tabs = useTabs()
  const { params, sessionKey, workspaceKey } = useSessionKey()
  const serverSDK = useServerSDK()
  const currentTab = params.id ? tabs.sessionTab(ServerConnection.key(serverSDK.server), params.id) : undefined
  const regions = {
    sideOpened: () => tabs.region(currentTab, "side"),
    setSideOpened: (opened: boolean) => tabs.setRegion(currentTab, "side", opened),
    // The bottom pane shows whenever it holds tabs until the user hides it.
    bottomOpened: () => tabs.region(currentTab, "bottom", true),
    setBottomOpened: (opened: boolean) => tabs.setRegion(currentTab, "bottom", opened),
    sessionWidth: () => tabs.regionSize(currentTab, "sessionWidth"),
    setSessionWidth: (width: number) => tabs.setRegionSize(currentTab, "sessionWidth", width),
    bottomHeight: () => tabs.regionSize(currentTab, "bottomHeight"),
    setBottomHeight: (height: number) => tabs.setRegionSize(currentTab, "bottomHeight", height),
    splitRatio: () => tabs.regionSize(currentTab, "splitRatio"),
    setSplitRatio: (ratio: number) => tabs.setRegionSize(currentTab, "splitRatio", ratio),
  }
  return {
    params,
    sessionKey,
    workspaceKey,
    tabKey: useMemo(() => {
      const tab = currentTab
      return tab && tabKey(tab)
    }, [currentTab]),
    // The layout reads these on every render; freezing them kept the first session's tabs and sizes.
    tabs: layout.tabs(sessionKey),
    view: layout.view(sessionKey, regions),
  }
}
