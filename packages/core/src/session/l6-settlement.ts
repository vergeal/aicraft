export * as L6Settlement from "./l6-settlement.js"

import { and, eq, gte } from "drizzle-orm"
import { Effect } from "effect"
import type { Message } from "@aicraft/ai/effect"
import { UserMessage } from "@aicraft/ai/effect"
import type { Database } from "../database/database.js"
import { SessionMessageTable } from "./sql.js"
import type { SessionSchema } from "./schema.js"

/**
 * Settlement for the memory layer (L6): what a conversation keeps as history, and what has to be said again.
 *
 * Memory retrieval is per-turn supply: the plugin appends a block to the tail of the request, and that block
 * is gone the moment the step ends. But a retrieved memory is not a per-turn supply — it is a fact the model
 * may need many turns later. So the first delivery of a memory is folded into the transcript as its own
 * durable row, and later turns read it from L3 instead of being sent it again. The memory then behaves like
 * anything else the model has already seen: it needs no re-injection, because it is in the history.
 *
 * The transcript is the ledger. What has been settled is read back out of L3 — the rows this file wrote — so
 * there is no second copy of that state to drift from it, and a compaction that folds those rows into a
 * summary retires them without any cleanup: the rows are no longer readable, so the next retrieval settles
 * them again. That is the whole epoch rule, expressed once.
 *
 * Two kinds of change are stated afterwards, and they are detected differently on purpose:
 *
 * - An edit is passive. The next retrieval that returns the memory sees an id it already settled with a
 *   different body, and restates it as updated.
 * - A removal is active. A memory merely missing from a retrieval is irrelevant, not deleted — retrieval is a
 *   relevance query — so deletion is never inferred. It is asked of the memory store directly, and only the
 *   memories this conversation actually settled are worth asking about.
 */

/** One memory as retrieval reported it. */
export interface Delivered {
  readonly name: string
  readonly text: string
}

export interface Settled {
  /**
   * The row to append to the transcript, or `undefined` when the conversation already knows everything this
   * turn has to say. Appending is how a memory stops being per-turn supply and becomes history.
   */
  readonly append?: string
  /** The entries this turn still had to state, for the panel's per-record view. */
  readonly items: ReadonlyArray<Delivered>
  /** The ids whose removal this row states, so the row can retire them when a later turn reads it back. */
  readonly removed: ReadonlyArray<string>
}

const encoder = new TextEncoder()

/** FNV-1a over the delivered text: the same bytes must produce the same key. */
const hash = (text: string) => {
  let value = 0x811c9dc5
  for (const byte of encoder.encode(text)) value = Math.imul(value ^ byte, 0x01000193)
  return (value >>> 0).toString(16)
}

/** What a settled row carries, so a later turn can recognize it without re-reading the block. */
export const marker = { kind: "memory", removed: "removed", updated: "updated" } as const

/**
 * The transcript row for memories this turn settled.
 *
 * The heading and the `[memory <id>]` tag are what tell the model that this is not something the user said.
 * A settled memory is a fact the session now holds, with the id that `memory_update` and `memory_forget` take,
 * and the connector word states why the row is here: first delivery, a body that changed, or one the user
 * removed. Without the id the model could not act on the memory by name later, and without the tag the lines
 * would read as user text — which is the failure that makes an injected fact get argued with.
 */
export const render = (lines: ReadonlyArray<string>) => ["## Memory", ...lines].join("\n")

const deliveredLine = (entry: Delivered) => `[memory ${entry.name}] ${entry.text}`
const updatedLine = (entry: Delivered) => `[memory ${entry.name} ${marker.updated}] ${entry.text}`
const removedLine = (name: string) =>
  `[memory ${name} ${marker.removed}] No longer available. The user deleted this memory; do not rely on it.`

/**
 * Works out what this turn has to add to the conversation.
 *
 * `known` is what earlier turns settled into this epoch's transcript, keyed by memory id. One thing can
 * differ per id — the body — and everything else is either new or already known.
 */
export const settle = (input: {
  readonly known: ReadonlyMap<string, string>
  readonly delivered: ReadonlyArray<Delivered>
  readonly absent: ReadonlyArray<string>
}): Settled => {
  const fresh = input.delivered.filter((entry) => !input.known.has(entry.name))
  const changed = input.delivered.filter((entry) => {
    const before = input.known.get(entry.name)
    return before !== undefined && before !== hash(entry.text)
  })
  // Only ids this conversation settled can be reported as removed; one that was never delivered was never
  // the model's to lose, and stating it would invent a fact about a memory it never saw.
  const removed = input.absent.filter((id) => input.known.has(id))
  if (fresh.length === 0 && changed.length === 0 && removed.length === 0) return { items: [], removed: [] }
  return {
    append: render([...fresh.map(deliveredLine), ...changed.map(updatedLine), ...removed.map(removedLine)]),
    items: [...fresh, ...changed],
    removed,
  }
}

/**
 * What this epoch's transcript already settled: `memory_id -> text hash`, read back from the rows themselves.
 *
 * `epochStart` is the sequence the current epoch begins at. A compaction advances it, which is exactly the
 * point where the rows that carried the memories stop being readable line by line, so starting there needs no
 * separate invalidation: the same cutoff that hides the transcript hides the settled state with it.
 */
export const known = (input: {
  readonly db: Database.Interface["db"]
  readonly sessionID: SessionSchema.ID
  readonly epochStart: number
}): Effect.Effect<ReadonlyMap<string, string>> =>
  input.db
    .select({ data: SessionMessageTable.data })
    .from(SessionMessageTable)
    .where(
      and(
        eq(SessionMessageTable.session_id, input.sessionID),
        eq(SessionMessageTable.type, "synthetic"),
        gte(SessionMessageTable.seq, input.epochStart),
      ),
    )
    .all()
    .pipe(
      Effect.orDie,
      Effect.map((rows) => {
        const settled = new Map<string, string>()
        for (const row of rows) {
          const metadata = (row.data as { metadata?: { memories?: unknown } }).metadata
          const memories = metadata?.memories
          if (!Array.isArray(memories)) continue
          for (const entry of memories as ReadonlyArray<{ id?: unknown; hash?: unknown }>) {
            if (typeof entry?.id !== "string" || typeof entry.hash !== "string") continue
            // A removal tombstone retires the id: later turns must settle it again if it comes back.
            if (entry.hash === marker.removed) settled.delete(entry.id)
            else settled.set(entry.id, entry.hash)
          }
        }
        return settled
      }),
    )

/**
 * The metadata a settled row carries, one entry per memory it states. Reader and writer share this shape, so
 * `known` cannot disagree with what was written.
 */
export const record = (input: {
  readonly settled: ReadonlyArray<Delivered>
  readonly removed: ReadonlyArray<string>
}) => ({
  memories: [
    ...input.settled.map((entry) => ({ id: entry.name, hash: hash(entry.text) })),
    ...input.removed.map((id) => ({ id, hash: marker.removed })),
  ],
})

/** Replaces the memory block the plugin appended, so the request carries only what settlement produced. */
export const rewrite = (input: {
  readonly messages: ReadonlyArray<Message>
  readonly blocked: ReadonlySet<string>
  readonly replacement: string
}): ReadonlyArray<Message> =>
  input.messages.map((message) => {
    if (message.role !== "user") return message
    const parts = message.content.flatMap((part): Array<typeof part> => {
      if (part.type !== "text" || !input.blocked.has(part.text)) return [part]
      if (input.replacement === "") return []
      return [{ ...part, text: input.replacement }]
    })
    if (parts.length === message.content.length && parts.every((part, index) => part === message.content[index]))
      return message
    return new UserMessage({ ...message, content: parts })
  })
