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
import { SessionMessage } from "@aicraft/core/session/message"
import { SessionSchema } from "@aicraft/core/session/schema"
import { SessionMessageTable } from "@aicraft/core/session/sql"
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
const record = { name: "mem_1", text: "用户说 pp 表示提交并推送" }

/** Writes the row settlement would append, so a later turn reads it back out of the transcript. */
const settleInto = (input: {
  db: Database.Interface["db"]
  sessionID: SessionSchema.ID
  seq: number
  settled: ReadonlyArray<{ name: string; text: string }>
  removed: ReadonlyArray<string>
}) => {
  const text = L6Settlement.render(input.settled.map((entry) => `[memory ${entry.name}] ${entry.text}`))
  const id = SessionMessage.ID.make(`msg_memory_${input.seq}`)
  return input.db
    .insert(SessionMessageTable)
    .values([
      {
        id,
        session_id: input.sessionID,
        type: "synthetic" as const,
        seq: input.seq,
        time_created: input.seq,
        time_updated: input.seq,
        data: {
          time: { created: input.seq },
          text,
          description: L6Settlement.marker.kind,
          metadata: L6Settlement.record({ settled: input.settled, removed: input.removed }),
        },
      },
    ])
    .run()
    .pipe(Effect.asVoid, Effect.orDie)
}

describe("L6Settlement", () => {
  it.effect("folds a memory into the transcript the first time and nothing the second", () =>
    Effect.gen(function* () {
      const sessionID = SessionSchema.ID.make("ses_l6_fold")
      const db = yield* setup(sessionID)

      const first = L6Settlement.settle({ known: new Map(), absent: [], delivered: [record] })
      expect(first.append).toBe(L6Settlement.render([`[memory mem_1] ${record.text}`]))
      expect(first.items).toEqual([record])

      yield* settleInto({ db, sessionID, seq: 1, settled: first.items, removed: [] })

      // The transcript now carries it, so a second retrieval has nothing to add.
      const second = L6Settlement.settle({
        known: yield* L6Settlement.known({ db, sessionID, epochStart: 0 }),
        absent: [],
        delivered: [record],
      })
      expect(second.append).toBeUndefined()
      expect(second.items).toEqual([])
    }),
  )

  it.effect("states an edited memory once, marked as an update", () =>
    Effect.gen(function* () {
      const sessionID = SessionSchema.ID.make("ses_l6_edit")
      const db = yield* setup(sessionID)
      const first = L6Settlement.settle({ known: new Map(), absent: [], delivered: [record] })
      yield* settleInto({ db, sessionID, seq: 1, settled: first.items, removed: [] })

      const edited = { name: "mem_1", text: "用户说 pp 表示提交并推送，且只提交自己的改动" }
      const next = L6Settlement.settle({
        known: yield* L6Settlement.known({ db, sessionID, epochStart: 0 }),
        absent: [],
        delivered: [edited],
      })

      expect(next.append).toContain(`[memory mem_1 ${L6Settlement.marker.updated}]`)
      expect(next.append).toContain(edited.text)
      expect(next.items).toEqual([edited])
    }),
  )

  it.effect("states a removal once, only for a memory this conversation settled", () =>
    Effect.gen(function* () {
      const sessionID = SessionSchema.ID.make("ses_l6_removed")
      const db = yield* setup(sessionID)
      const first = L6Settlement.settle({ known: new Map(), absent: [], delivered: [record] })
      yield* settleInto({ db, sessionID, seq: 1, settled: first.items, removed: [] })
      const known = yield* L6Settlement.known({ db, sessionID, epochStart: 0 })

      const next = L6Settlement.settle({ known, absent: ["mem_1", "mem_never_delivered"], delivered: [] })
      expect(next.append).toContain(`[memory mem_1 ${L6Settlement.marker.removed}]`)
      expect(next.removed).toEqual(["mem_1"])
      expect(JSON.stringify(next)).not.toContain("mem_never_delivered")

      // Written down, it stops repeating: the tombstone retires the id.
      yield* settleInto({ db, sessionID, seq: 2, settled: [], removed: next.removed })
      const after = L6Settlement.settle({
        known: yield* L6Settlement.known({ db, sessionID, epochStart: 0 }),
        absent: ["mem_1"],
        delivered: [],
      })
      expect(after.append).toBeUndefined()
    }),
  )

  it.effect("re-settles everything after a compaction advances the epoch start", () =>
    Effect.gen(function* () {
      const sessionID = SessionSchema.ID.make("ses_l6_epoch")
      const db = yield* setup(sessionID)
      const first = L6Settlement.settle({ known: new Map(), absent: [], delivered: [record] })
      yield* settleInto({ db, sessionID, seq: 1, settled: first.items, removed: [] })

      // A compaction folded the row that carried it into a summary, so the new epoch starts past it.
      const compacted = L6Settlement.settle({
        known: yield* L6Settlement.known({ db, sessionID, epochStart: 2 }),
        absent: [],
        delivered: [record],
      })
      expect(compacted.append).toBe(L6Settlement.render([`[memory mem_1] ${record.text}`]))
    }),
  )

  it.effect("keeps L6 on the request for a first delivery, and drops it once the transcript has it", () =>
    Effect.gen(function* () {
      const plain = (block: string) => [
        Message.make({
          id: "msg_turn",
          role: "user",
          content: [Message.text("pp 是什么意思"), Message.text(block)],
        }),
      ]
      // L6 is a live injection channel: the step that first learns a memory is the step that has to read it.
      const first = L6Settlement.settle({ known: new Map(), absent: [], delivered: [record] })
      const kept = L6Settlement.rewrite({
        messages: plain(BLOCK),
        blocked: new Set([BLOCK]),
        replacement: first.append ?? "",
      })
      expect(JSON.stringify(kept)).toContain(`[memory mem_1] ${record.text}`)
      expect(JSON.stringify(kept)).not.toContain("Relevant memory")

      // Once the transcript carries it, the request keeps only what the user typed.
      const dropped = L6Settlement.rewrite({ messages: plain(BLOCK), blocked: new Set([BLOCK]), replacement: "" })
      expect(dropped[0]?.content).toHaveLength(1)
      expect(JSON.stringify(dropped)).toContain("pp 是什么意思")
      expect(JSON.stringify(dropped)).not.toContain("Relevant memory")
    }),
  )
})
