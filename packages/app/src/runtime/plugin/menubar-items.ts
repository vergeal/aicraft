/** @jsxImportSource react */
import { createContext, useContext, useEffect, useRef } from "react"
import { createStore, type Store } from "@aicraft/ui/state"
import { createSetStore, type SetStoreFunction } from "@/runtime/persistence/set-store"
import type { Bridge, BridgeMenubarItem } from "@aicraft/aix/gui/host"

/** MenubarItem contributions from main plugins, for the in-app menu on Windows and Linux. */
export function createMenubarItems(bridge: Bridge | undefined) {
  // The store outlives a render: it is what a menubar message writes into, and a fresh one per render would drop the
  // items main already sent. The factory itself runs every render because it owns an effect.
  const owned = useRef<
    | {
        store: Store<{ items: BridgeMenubarItem[] }>
        setState: SetStoreFunction<{ items: BridgeMenubarItem[] }>
      }
    | undefined
  >(undefined)
  if (!owned.current) {
    const store = menubarStore()
    owned.current = { store, setState: createSetStore(store) }
  }
  const { store, setState } = owned.current
  // Unconditional, because a hook cannot be skipped: `bridge` is the window's side of main and is either there for
  // the whole mount or never, so the guard belongs inside the effect.
  useEffect(() => {
    if (!bridge) return
    return bridge.on((message) => {
      if (message.type === "menubarItems") setState("items", [...message.items])
    })
    // `bridge` never changes for one mount.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return {
    items: () => store.getState().items,
    run: (id: string) => bridge?.runMenubarItem(id),
  }
}
function menubarStore() {
  return createStore<{
    items: BridgeMenubarItem[]
  }>({
    items: [],
  })
}
const MenubarItemsContext = createContext<ReturnType<typeof createMenubarItems> | undefined>(undefined)
export const MenubarItemsProvider = MenubarItemsContext.Provider
export function useMenubarItems() {
  return useContext(MenubarItemsContext)
}
