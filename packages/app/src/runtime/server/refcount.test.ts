/** @jsxImportSource react */
import { expect, test } from "bun:test"
import { createRoot } from "react-dom/client"
import { act, createElement } from "react"
import { createRefCountMap } from "./refcount"
import { pathKey } from "@/workspaces/path-key"
test.each([
  {
    name: "the same key",
    keys: ["/project", "/project"],
    normalize: undefined,
    removed: "/project",
  },
  {
    name: "equivalent paths",
    keys: ["C:\\repo", "C:/repo/"],
    normalize: pathKey,
    removed: "C:/repo",
  },
])("keeps an item for $name until its last owner is disposed", async ({ keys, normalize, removed }) => {
  const calls: string[] = []
  const map = createRefCountMap(
    (key) => key,
    (key) => calls.push(key),
    normalize,
  )

  // The map registers its release in an effect, so the owners are real mounted components:
  // unmounting one runs its cleanup, exactly as the owner tree did before the migration.
  const hosts = keys.map(() => document.createElement("div"))
  const roots = hosts.map((host) => createRoot(host))

  function Owner(props: { item: string }) {
    map(props.item)
    return null
  }

  keys.forEach((key, index) => {
    act(() => roots[index]!.render(createElement(Owner, { item: key })))
  })
  act(() => roots[0]!.unmount())
  expect(calls).toEqual([])
  act(() => roots[1]!.unmount())
  expect(calls).toEqual([removed])
})
