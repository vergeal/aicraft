/** @jsxImportSource react */
import type { Platform } from "../../../../app/src/runtime/platform/platform"
import { createContext, useContext, createElement } from "react"
import { ParentProps } from "@aicraft/ui/react"
const value: Platform = {
  platform: "web",
  openExternal() {},
  restart: async () => {},
  notify: async () => {},
  fetch: globalThis.fetch.bind(globalThis),
}
const Context = createContext<Platform>(value)
export function PlatformProvider(
  props: ParentProps<{
    value: Platform
  }>,
) {
  return createElement(Context.Provider, {
    value: props.value,
    get children() {
      return props.children
    },
  })
}
export function usePlatform() {
  return useContext(Context)
}
