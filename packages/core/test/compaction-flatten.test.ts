import { describe, expect, test } from "bun:test"
import { Message } from "@aicraft/ai/effect"
import { flattenMessage } from "@aicraft/core/session/compaction"

/**
 * A compaction transcript is the only view a summary has of an earlier turn, so what each shortening level
 * keeps is the whole question. Thinking is the part that carries why a path was taken, which is why it is no
 * longer dropped outright.
 */
const message = (content: Parameters<typeof Message.assistant>[0]) => Message.assistant(content)

describe("flattenMessage", () => {
  test("carries thinking at full detail", () => {
    expect(flattenMessage(message([{ type: "reasoning", text: "checked the schema, it has no index" }]), 0)).toBe(
      "[Assistant thinking]: checked the schema, it has no index",
    )
  })

  test("clips it at the first level like tool output", () => {
    const long = "x".repeat(3_000)
    const clipped = flattenMessage(message([{ type: "reasoning", text: long }]), 1)
    expect(clipped).toContain("[Assistant thinking]:")
    expect(clipped).toContain("characters omitted")
    expect(clipped.length).toBeLessThan(long.length)
  })

  test("replaces it with a label rather than its body at the level that drops outputs", () => {
    expect(flattenMessage(message([{ type: "reasoning", text: "some thinking" }]), 2)).toBe(
      "[Assistant thinking omitted]",
    )
  })

  test("leaves an empty segment out entirely", () => {
    expect(flattenMessage(message([{ type: "reasoning", text: "" }]), 0)).toBe("")
  })

  test("keeps thinking and text in the order the model wrote them", () => {
    const line = flattenMessage(
      message([
        { type: "reasoning", text: "first the reason" },
        { type: "text", text: "then the answer" },
      ]),
      0,
    )
    expect(line).toBe("[Assistant thinking]: first the reason\n[Assistant]: then the answer")
  })
})
