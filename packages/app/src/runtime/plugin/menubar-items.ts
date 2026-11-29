/** @jsxImportSource react */
import { createContext, useContext, useEffect } from "react"
import { createStore } from "@aicraft/ui/state"
import { createSetStore } from "@/runtime/persistence/set-store"
import type { Bridge, BridgeMenubarItem } from "@aicraft/aix/gui/host"

/** MenubarItem contributions from main plugins, for the in-app menu on Windows and Linux. */
export function createMenubarItems(bridge: Bridge | undefined) {
  const store = createStore<{
    items: BridgeMenubarItem[]
  }>({
    items: [],
  })
  const setState = createSetStore(store)
  if (bridge)
    useEffect(() => {
      return bridge.on((message) => {
        if (message.type === "menubarItems") setState("items", [...message.items])
      })
    }, [])
  return {
    items: () => store.getState().items,
    run: (id: string) => bridge?.runMenubarItem(id),
  }
}
const MenubarItemsContext = createContext<ReturnType<typeof createMenubarItems> | undefined>(undefined)
export const MenubarItemsProvider = MenubarItemsContext.Provider
export function useMenubarItems() {
  return useContext(MenubarItemsContext)
}
