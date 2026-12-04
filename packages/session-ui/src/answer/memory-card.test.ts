import { describe, expect, test } from "bun:test"
import type { JsonValue } from "@aicraft/client/promise"
import { memoryItems } from "./memory-items"
import type { NodePayload } from "./types"

type ToolNode = Extract<NodePayload, { kind: "tool" }>["tool"]

const save = (input: Record<string, JsonValue>): ToolNode => ({
  type: "tool",
  id: "tool_1",
  name: "memory_save",
  state: { status: "completed", input, content: [{ type: "text", text: "" }] },
  time: { created: 1, completed: 2 },
})

const listing = (output: JsonValue): ToolNode => ({
  type: "tool",
  id: "tool_2",
  name: "memory_search",
  state: { status: "completed", input: { query: "分支" }, content: [{ type: "text", text: "" }], metadata: { output } },
  time: { created: 1, completed: 2 },
})

describe("memory card", () => {
  test("a save shows its body, tags, scope and trigger", () => {
    expect(memoryItems(save({ text: "分支用短横线", tags: ["git"], scope: "project", trigger: "pp" }))).toEqual([
      { text: "分支用短横线", tags: ["git"], scope: "project", triggers: ["pp"] },
    ])
  })

  test("a search shows every entry its value returned", () => {
    expect(
      memoryItems(
        listing({
          query: "分支",
          entries: [
            { id: "mem_a", scope: "project", text: "分支用短横线", tags: ["git"], topic: ["pp"] },
            { id: "mem_b", scope: "global", text: "回复简洁", tags: [] },
          ],
        }),
      ),
    ).toEqual([
      { text: "分支用短横线", tags: ["git"], scope: "project", triggers: ["pp"] },
      { text: "回复简洁", tags: [], scope: "global", triggers: [] },
    ])
  })

  test("nothing to show falls back to the raw card", () => {
    expect(memoryItems(listing({}))).toEqual([])
    expect(memoryItems(save({ text: "   " }))).toEqual([])
    expect(memoryItems({ ...listing({}), name: "bash" })).toEqual([])
  })
})
