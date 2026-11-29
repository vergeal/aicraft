import { describe, expect, test } from "bun:test"
import { createStore, mutate, replace, setValue, snapshot } from "./store"

describe("createStore", () => {
  test("mutate writes through an immer draft", () => {
    const store = createStore({ rows: [{ id: "a", count: 1 }], total: 0 })

    mutate(store, (draft) => {
      draft.total += 1
      draft.rows[0]!.count = 5
    })

    expect(snapshot(store).total).toBe(1)
    expect(snapshot(store).rows[0]!.count).toBe(5)
  })

  test("mutate leaves untouched branches identical", () => {
    const store = createStore({ left: { value: 1 }, right: { value: 2 } })
    const before = snapshot(store).right

    mutate(store, (draft) => {
      draft.left.value = 9
    })

    // A structural-sharing store is what keeps an unrelated subtree from
    // re-rendering, so this is the property the migration depends on.
    expect(snapshot(store).right).toBe(before)
  })

  test("setValue swaps the whole state", () => {
    const store = createStore({ value: 1 })
    setValue(store, { value: 2 })
    expect(snapshot(store)).toEqual({ value: 2 })
  })
})

describe("replace", () => {
  test("keeps identity for an unchanged row and swaps a changed one", () => {
    const previous = [
      { id: "a", text: "same" },
      { id: "b", text: "old" },
    ]
    const next = [
      { id: "a", text: "same" },
      { id: "b", text: "new" },
    ]

    const merged = replace(previous, next, (row) => row.id)

    expect(merged[0]).toBe(previous[0]!)
    expect(merged[1]).not.toBe(previous[1]!)
  })

  test("drops rows that left the snapshot and adds new ones", () => {
    const merged = replace([{ id: "a", n: 1 }], [{ id: "b", n: 2 }], (row) => row.id)
    expect(merged.map((row) => row.id)).toEqual(["b"])
  })
})
