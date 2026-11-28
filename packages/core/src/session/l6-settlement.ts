export * as L6Settlement from "./l6-settlement.js"

import { and, eq } from "drizzle-orm"
import { Message, UserMessage } from "@aicraft/ai/effect"
import { Effect } from "effect"
import type { Database } from "../database/database.js"
import { ContextDeliveryTable } from "./sql.js"
import type { SessionSchema } from "./schema.js"

/**
 * What the memory layer has already told this conversation, and the cut that follows from it.
 *
 * L6 is the only layer regenerated from a relevance query on every turn, so its natural behaviour is to
 * repeat itself: a memory stays relevant for many turns, and each one re-sent it. Measured on a live
 * session, one `mem_*` appeared in ten consecutive turns at 442 characters each.
 *
 * The watermark lives in `context_delivery`, scoped to the Session's current epoch. Scoping matters more
 * than persistence: compaction folds the turns that carried these blocks into a summary, so after an epoch
 * advance the model may not have them at all, and a watermark that survived would suppress exactly the
 * re-delivery that fixes it. A row from an older epoch is therefore invisible rather than deleted, which
 * makes the rule self-healing instead of dependent on a cleanup running at the right moment.
 */

/** One entry a supplier reported, as the audit carries it. */
export interface Delivered {
  readonly name: string
  readonly text: string
}

export interface Settled {
  /** Text to send, trimmed to what this conversation has not seen. Empty means send nothing. */
  readonly text: string
  /** The entries this text actually carried, for the panel's per-record view. */
  readonly items: ReadonlyArray<Delivered>
}

const encoder = new TextEncoder()

/** A stable identity for one entry's text: the same bytes must produce the same key. */
const hash = (text: string) => {
  let value = 0x811c9dc5
  const bytes = encoder.encode(text)
  for (const byte of bytes) value = Math.imul(value ^ byte, 0x01000193)
  return (value >>> 0).toString(16)
}

/**
 * Drops what this Session has already been shown in its current epoch.
 *
 * Returns the records to record as delivered alongside the text to send, so the caller writes the watermark
 * only for what actually rode the request — a step that never reaches the provider must not consume it.
 */
export const settle = (input: {
  readonly db: Database.Interface["db"]
  readonly sessionID: SessionSchema.ID
  /** The Session's current context epoch; a delivery from any other epoch is ignored. */
  readonly epoch: number
  readonly delivered: ReadonlyArray<Delivered>
  /** The supplier's own block, sent whole on the first delivery of an epoch so its header stays intact. */
  readonly block?: string
}): Effect.Effect<Settled> =>
  Effect.gen(function* () {
    const seen = yield* input.db
      .select({ entry: ContextDeliveryTable.entry, textHash: ContextDeliveryTable.text_hash })
      .from(ContextDeliveryTable)
      .where(and(eq(ContextDeliveryTable.session_id, input.sessionID), eq(ContextDeliveryTable.epoch, input.epoch)))
      .all()
      .pipe(Effect.orDie)
    const known = new Map(seen.map((row) => [row.entry, row.textHash]))

    // An entry missing from this retrieval is not an entry that was deleted: retrieval is a relevance query,
    // so a turn about something else simply does not return it. Only what is new or changed is worth lines.
    const fresh = input.delivered.filter((entry) => known.get(entry.name) !== hash(entry.text))
    if (fresh.length === 0) return { text: "", items: [] }

    const first = known.size === 0
    return {
      text: first
        ? // Nothing has been shown in this epoch yet, so the supplier's own block is the right shape: it
          // carries the header and the whole list, which is what a reader needs before any diff makes sense.
          // Falling back to the bare entries loses that header, which is what the block is anchored by.
          (input.block ?? input.delivered.map((entry) => entry.text).join("\n"))
        : [MEMORY_CHANGES_HEADER, ...fresh.map((entry) => `- ${entry.text}`)].join("\n"),
      items: fresh,
    }
  })

/** Records the entries a request actually carried, so the next step or turn skips them. */
export const record = (input: {
  readonly db: Database.Interface["db"]
  readonly sessionID: SessionSchema.ID
  readonly epoch: number
  readonly delivered: ReadonlyArray<Delivered>
}): Effect.Effect<void> =>
  input.delivered.length === 0
    ? Effect.void
    : Effect.forEach(
        input.delivered,
        (entry) =>
          input.db
            .insert(ContextDeliveryTable)
            .values({
              session_id: input.sessionID,
              entry: entry.name,
              text_hash: hash(entry.text),
              epoch: input.epoch,
            })
            .onConflictDoUpdate({
              target: [ContextDeliveryTable.session_id, ContextDeliveryTable.entry],
              set: { text_hash: hash(entry.text), epoch: input.epoch },
            })
            .run()
            .pipe(Effect.asVoid, Effect.orDie),
        { discard: true },
      ).pipe(Effect.asVoid)

/**
 * Heading for a settled block. It says the list is a diff, so a short list is not read as "memory was nearly
 * empty this turn".
 */
const MEMORY_CHANGES_HEADER =
  "## Memory changes since you last saw them\nOnly what is new or changed. Anything not listed is unchanged from what you were shown earlier in this conversation."

/**
 * Rewrites the request so the memory layer carries only what this conversation has not been shown.
 *
 * The memory plugin appends its block to the tail of the prompt message, so the block is one text part of a
 * `user` message. Matching it by its exact text — the same string the supplier reported — keeps this from
 * touching anything else the hook appended, and a block that is no longer present is left alone rather than
 * guessed at.
 *
 * Returns the request with the part replaced, the entries that now ride it, and the entries to record. An
 * empty replacement drops the part entirely, which is the ordinary case once a conversation has seen its
 * memories: nothing is re-sent, and the user message returns to exactly the text the user typed.
 */
export const apply = (input: {
  readonly db: Database.Interface["db"]
  readonly sessionID: SessionSchema.ID
  readonly epoch: number
  readonly messages: ReadonlyArray<Message>
  readonly injected:
    | ReadonlyArray<{
        readonly key: string
        readonly layer?: string
        readonly text: string
        readonly items?: ReadonlyArray<{ readonly name: string; readonly text: string }>
      }>
    | undefined
}) =>
  Effect.gen(function* () {
    const memory = (input.injected ?? []).filter((entry) => entry.layer === "L6" && entry.key === "memory")
    if (memory.length === 0) return { messages: input.messages, recorded: [], injected: input.injected ?? [] }

    const settled = yield* Effect.forEach(memory, (entry) =>
      settle({
        db: input.db,
        sessionID: input.sessionID,
        epoch: input.epoch,
        delivered: (entry.items ?? []).map((item) => ({ name: item.name, text: item.text })),
        block: entry.text,
      }),
    )
    const replacement = settled
      .map((entry) => entry.text)
      .filter((text) => text !== "")
      .join("\n\n")

    const blocks = new Set(memory.map((entry) => entry.text))
    return {
      messages: input.messages.map((message) => rewrite(message, blocks, replacement)),
      recorded: settled.flatMap((entry) => entry.items),
      // The audit has to describe what the model actually read: a panel that lists the retrieval while the
      // request carried a cut reports bytes that never existed.
      injected: (input.injected ?? []).flatMap((entry) => {
        if (entry.layer !== "L6" || entry.key !== "memory") return [entry]
        if (replacement === "") return []
        return [{ ...entry, text: replacement, items: settled.flatMap((part) => part.items) }]
      }),
    }
  })

/** Replaces (or drops) the memory block inside one message, leaving every other part untouched. */
const rewrite = (message: Message, blocks: ReadonlySet<string>, replacement: string) => {
  if (message.role !== "user") return message
  const parts = message.content.flatMap((part): Array<typeof part> => {
    if (part.type !== "text" || !blocks.has(part.text)) return [part]
    if (replacement === "") return []
    return [{ ...part, text: replacement }]
  })
  if (parts.length === message.content.length && parts.every((part, index) => part === message.content[index]))
    return message
  return new UserMessage({ ...message, content: parts })
}
