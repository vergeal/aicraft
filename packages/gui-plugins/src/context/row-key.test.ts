import { describe, expect, test } from "bun:test"
import { RowKey } from "./row-key"

describe("assembly row key", () => {
  test("distinguishes one source listed twice in the same segment", () => {
    // The reported bug: the message segment showed core/skill-guidance twice, once as the pending notice
    // and once as the block the request actually sent. One key for both meant they expanded together.
    const notice = RowKey.make({ section: "message", origin: "notice", index: 0, source: "core/skill-guidance" })
    const sent = RowKey.make({ section: "message", origin: "sent", index: 0, source: "core/skill-guidance" })

    expect(notice).not.toBe(sent)
  })

  test("distinguishes two rows that share source and list", () => {
    const first = RowKey.make({ section: "message", origin: "sent", index: 0, source: "core/codemode" })
    const second = RowKey.make({ section: "message", origin: "sent", index: 1, source: "core/codemode" })

    expect(first).not.toBe(second)
  })

  test("keeps the same identity in different segments apart", () => {
    const system = RowKey.make({ section: "system", origin: "baseline", index: 0, source: "core/codemode" })
    const message = RowKey.make({ section: "message", origin: "baseline", index: 0, source: "core/codemode" })

    expect(system).not.toBe(message)
  })

  test("is stable for the same row described twice", () => {
    const input = { section: "message", origin: "sent" as const, index: 3, source: "core/environment" }

    expect(RowKey.make(input)).toBe(RowKey.make(input))
  })
})
