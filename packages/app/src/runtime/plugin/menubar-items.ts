/** @jsxImportSource react */
import { createContext, useContext } from "react"
import { createStore } from "@aicraft/ui/react"
import type { Bridge, BridgeMenubarItem } from "@aicraft/aix/gui/host"

/** MenubarItem contributions from main plugins, for the in-app menu on Windows and Linux. */
export function createMenubarItems(bridge: Bridge | undefined) {
  const [state, setState] = createStore<{
    items: BridgeMenubarItem[]
  }>({
    items: [],
  })
  if (bridge)
    useEffect(() => {
      return bridge.on((message) => {
        if (message.type === "menubarItems")
          setState(
            "items",
            reconcile([...message.items], {
              key: "id",
            }),
          )
      })
    }, [])
  return {
    items: () => state.items,
    run: (id: string) => bridge?.runMenubarItem(id),
  }
}
const MenubarItemsContext = createContext<ReturnType<typeof createMenubarItems>>()
export const MenubarItemsProvider = MenubarItemsContext.Provider
export function useMenubarItems() {
  return useContext(MenubarItemsContext)
}
