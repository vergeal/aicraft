import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { Message } from "@aicraft/ai/effect"
import { Bus } from "@aicraft/core/bus"
import { Database } from "@aicraft/core/database/database"
import { AppNodeBuilder } from "@aicraft/core/effect/app-node-builder"
import { LayerNode } from "@aicraft/util/effect/layer-node"
import { L6Settlement } from "@aicraft/core/session/l6-settlement"
import { Project } from "@aicraft/core/project"
import { ProjectTable } from "@aicraft/core/project/sql"
import { AbsolutePath } from "@aicraft/core/schema"
import { SessionSchema } from "@aicraft/core/session/schema"
import { SessionTable } from "@aicraft/core/session/sql"
import { testEffect } from "./lib/effect"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([Database.node, Bus.node])))

const setup = (sessionID: SessionSchema.ID) =>
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* db
      .insert(ProjectTable)
      .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* db
      .insert(SessionTable)
      .values({
        id: sessionID,
        project_id: Project.ID.global,
        slug: "l6-settlement-test",
        directory: "/project",
        title: "L6 settlement test",
        version: "test",
      })
      .run()
      .pipe(Effect.orDie)
    return db
  })

const BLOCK = "## Relevant memory (retrieved for this turn)\n- 用户说 pp 表示提交并推送"

const messages = (block = BLOCK) => [
  Message.make({ id: "msg_turn", role: "user", content: [Message.text("pp 是什么意思"), Message.text(block)] }),
]

const injected = (block = BLOCK, entry = "用户说 pp 表示提交并推送") => [
  { key: "memory", layer: "L6", text: block, items: [{ name: "mem_1", text: entry }] },
]

describe("L6Settlement", () => {
  it.effect("delivers the whole block the first time and nothing the second", () =>
    Effect.gen(function* () {
      const sessionID = SessionSchema.ID.make("ses_l6_first")
      const db = yield* setup(sessionID)

      const first = yield* L6Settlement.apply({
        db,
        sessionID,
        epoch: 1,
        messages: messages(),
        injected: injected(),
      })
      // Nothing shown yet, so the retrieval's own text rides as the supplier wrote it.
      // The supplier's own text rides as written; settlement only rewrites, it never re-renders.
      expect(JSON.stringify(first.messages)).toContain("Relevant memory")
      expect(first.recorded.map((entry) => entry.name)).toEqual(["mem_1"])

      yield* L6Settlement.record({ db, sessionID, epoch: 1, delivered: first.recorded })

      // Second turn: the same memory is already told, so the block is dropped and the prompt is what the
      // user typed, with nothing appended. The block text is the supplier's own, unchanged — settlement
      // rewrites the request, never the retrieval the plugin reported.
      const second = yield* L6Settlement.apply({
        db,
        sessionID,
        epoch: 1,
        messages: messages(),
        injected: injected(),
      })

      expect(second.messages[0]!.content).toHaveLength(1)
      expect(second.messages[0]!.content[0]).toMatchObject({ type: "text", text: "pp 是什么意思" })
      expect(second.recorded).toEqual([])
      expect(second.injected).toEqual([])
    }),
  )

  it.effect("re-delivers everything after the epoch advances", () =>
    Effect.gen(function* () {
      const sessionID = SessionSchema.ID.make("ses_l6_epoch")
      const db = yield* setup(sessionID)

      const first = yield* L6Settlement.apply({ db, sessionID, epoch: 1, messages: messages(), injected: injected() })
      yield* L6Settlement.record({ db, sessionID, epoch: 1, delivered: first.recorded })

      // A compaction folded the turn that carried the block, so the new epoch has shown the model nothing.
      const compacted = yield* L6Settlement.apply({ db, sessionID, epoch: 2, messages: messages(), injected: injected() })

      expect(compacted.recorded.map((entry) => entry.name)).toEqual(["mem_1"])
      expect(compacted.messages[0]!.content).toHaveLength(2)
    }),
  )

  it.effect("announces a changed memory but not an unchanged one", () =>
    Effect.gen(function* () {
      const sessionID = SessionSchema.ID.make("ses_l6_changed")
      const db = yield* setup(sessionID)

      const first = yield* L6Settlement.apply({ db, sessionID, epoch: 1, messages: messages(), injected: injected() })
      yield* L6Settlement.record({ db, sessionID, epoch: 1, delivered: first.recorded })

      const edited = "## Relevant memory (retrieved for this turn)\n- 用户说 pp 表示提交并推送，且只提交自己的改动"
      const next = yield* L6Settlement.apply({
        db,
        sessionID,
        epoch: 1,
        messages: messages(edited),
        injected: injected(edited, "用户说 pp 表示提交并推送，且只提交自己的改动"),
      })

      expect(next.recorded.map((entry) => entry.name)).toEqual(["mem_1"])
      const text = JSON.stringify(next.messages)
      // The cut is a diff, so it says so instead of looking like the retrieval's own header.
      expect(text).toContain("Memory changes since you last saw them")
      expect(text).toContain("只提交自己的改动")
    }),
  )

  it.effect("leaves a request with no memory block untouched", () =>
    Effect.gen(function* () {
      const sessionID = SessionSchema.ID.make("ses_l6_none")
      const db = yield* setup(sessionID)
      const plain = [Message.make({ id: "msg_plain", role: "user", content: [Message.text("hello")] })]

      const result = yield* L6Settlement.apply({ db, sessionID, epoch: 1, messages: plain, injected: undefined })

      expect(result.messages).toEqual(plain)
      expect(result.recorded).toEqual([])
    }),
  )
})
