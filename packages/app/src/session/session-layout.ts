/** @jsxImportSource react */
import { useMemo } from "react"
import { useParams } from "react-router"
import { base64Encode } from "@aicraft/util/encode"
import { useLayout } from "@/shell/state/layout"
import { tabKey, useTabs } from "@/shell/tabs/tabs"
import { useServerSDK } from "@/runtime/server/client"
import { ServerConnection } from "@/runtime/server/registry"
import { SessionRouteKey, SessionStateKey } from "@/runtime/server/scope"
import { useWorkspaceLocation } from "@/workspaces/location"

/**
 * The two keys a session route implies.
 *
 * `sessionKey` names one session, so it changes with `params.id`. A memo that omits the id pins every
 * layout read behind it — scroll position, panel widths, side pane tabs — to whichever session was open
 * when the memo first ran, and switching sessions then keeps acting on the old one.
 */
export function useSessionKey() {
  const params = useParams()
  const location = useWorkspaceLocation()
  const serverSDK = useServerSDK()
  // Both follow the route: a captured copy keeps the first session's scope and directory.
  const scope = serverSDK.scope
  const directory = base64Encode(location().directory)
  const workspaceKey = useMemo(
    () => SessionStateKey.from(scope, SessionRouteKey.fromRoute(directory)),
    [scope, directory],
  )
  const sessionKey = useMemo(
    () => SessionStateKey.from(scope, SessionRouteKey.fromRoute(directory, params.id)),
    [scope, directory, params.id],
  )
  return { params, sessionKey, workspaceKey }
}

/**
 * The layout a session route renders inside: its parameters, its persisted keys, its side and bottom
 * regions, and the chat panel width.
 *
 * `regions` is memoised on purpose. `layout.view` builds a fresh object on every call, and its
 * `side.opened` / `session.resize` members are the region callbacks themselves; a region object rebuilt
 * each render would hand every subscriber a different function for the same pane.
 */
export function useSessionLayout() {
  const layout = useLayout()
  const tabs = useTabs()
  const { params, sessionKey, workspaceKey } = useSessionKey()
  const serverSDK = useServerSDK()
  const currentTab = params.id ? tabs.sessionTab(ServerConnection.key(serverSDK.server), params.id) : undefined
  const regions = useMemo(
    () => ({
      sideOpened: () => tabs.region(currentTab, "side"),
      setSideOpened: (opened: boolean) => tabs.setRegion(currentTab, "side", opened),
      // The bottom pane shows whenever it holds tabs, until the user hides it.
      bottomOpened: () => tabs.region(currentTab, "bottom", true),
      setBottomOpened: (opened: boolean) => tabs.setRegion(currentTab, "bottom", opened),
      sessionWidth: () => tabs.regionSize(currentTab, "sessionWidth"),
      setSessionWidth: (width: number) => tabs.setRegionSize(currentTab, "sessionWidth", width),
      bottomHeight: () => tabs.regionSize(currentTab, "bottomHeight"),
      setBottomHeight: (height: number) => tabs.setRegionSize(currentTab, "bottomHeight", height),
      splitRatio: () => tabs.regionSize(currentTab, "splitRatio"),
      setSplitRatio: (ratio: number) => tabs.setRegionSize(currentTab, "splitRatio", ratio),
    }),
    [tabs, currentTab],
  )
  return {
    params,
    sessionKey,
    workspaceKey,
    tabKey: currentTab ? tabKey(currentTab) : undefined,
    tabs: layout.tabs(sessionKey),
    view: layout.view(sessionKey, regions),
  }
}
