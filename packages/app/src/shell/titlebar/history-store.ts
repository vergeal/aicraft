/** @jsxImportSource react */
import { useEffect } from "react"
import { createStore } from "@aicraft/ui/state"
import { useStoreOnce, useStoreValue } from "@aicraft/ui/state/react"
import { createSetStore } from "@/runtime/persistence/set-store"
import { useLocation, useNavigate } from "react-router"
import { applyPath, backPath, forwardPath, type HistoryLocation } from "./history"

/**
 * The window's back and forward stack. Both titlebars read it, so the replica controls move through the same
 * entries as the app menu commands instead of depending on the browser's own history.
 */
export function createTitlebarHistory() {
  const navigate = useNavigate()
  const location = useLocation()
  // Once per component: a store created in the body would be replaced on every render, wiping the entries the back
  // and forward controls move through and leaving both permanently disabled.
  const historyStore = useStoreOnce(() =>
    createStore<{
      stack: HistoryLocation[]
      index: number
      action: "back" | "forward" | undefined
    }>({
      stack: [],
      index: 0,
      action: undefined,
    }),
  )
  // Subscribed, not read: the replica titlebar renders `disabled={!canBack()}`, and a live read never repainted the
  // controls when an entry arrived.
  const history = useStoreValue(historyStore)
  const setHistory = createSetStore(historyStore)
  const path = () => `${location.pathname}${location.search}${location.hash}`
  // Keyed on the router location: the empty-dependency version recorded only the first address, so the stack never
  // grew past the page the window opened on.
  useEffect(() => {
    const current = {
      url: path(),
      state: location.state,
    }
    const next = applyPath(historyStore.getState(), current)
    if (next === historyStore.getState()) return
    setHistory(next)
  }, [location])
  const back = () => {
    const next = backPath(historyStore.getState())
    if (!next) return
    setHistory(next.state)
    navigate(next.to.url, {
      state: next.to.state,
    })
  }
  const forward = () => {
    const next = forwardPath(historyStore.getState())
    if (!next) return
    setHistory(next.state)
    navigate(next.to.url, {
      state: next.to.state,
    })
  }
  return {
    path,
    back,
    forward,
    canBack: () => history.index > 0,
    canForward: () => history.index < history.stack.length - 1,
  }
}
