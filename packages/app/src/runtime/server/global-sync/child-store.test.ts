/** @jsxImportSource react */
import { describe, expect, test } from "bun:test"
import { createStore } from "@aicraft/ui/state"
import { createSetStore } from "@/runtime/persistence/set-store"
import { createChildStoreManager } from "./child-store"
import { ServerScope } from "@/runtime/server/scope"
import type { Data } from "@aicraft/client/solid"
import type { createPersisted } from "@/runtime/persistence/storage"
import type { Platform } from "@/runtime/platform/platform"
const persist: typeof createPersisted = (_target, _schema, initial) => {
  const store = createStore(initial as object)
  return [
    store.getState() as never,
    createSetStore(store),
    null,
    Object.assign(() => true, {
      promise: undefined,
    }),
  ]
}
const path = {
  state: "",
  config: "",
  worktree: "",
  directory: "",
  home: "",
}

// SAFETY: the child store reads only this location info, and only from its getters.
// oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
const data = {
  location: {
    info: () => undefined,
  },
} as unknown as Data
describe("createChildStoreManager", () => {
  test("provides the requested directory while its location is loading", () => {
    const manager = createChildStoreManager({
      scope: ServerScope.local,
      persist,
      platform: {} as Platform,
      translate: (key) => key,
      data,
      global: {
        path,
      },
    })
    const [store] = manager.child("/project")
    expect(store.path.directory).toBe("/project")
    expect(store.path.worktree).toBe("")
  })
})
