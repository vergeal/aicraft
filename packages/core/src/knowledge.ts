export * as Knowledge from "./knowledge.js"

import { and, eq, gt, inArray, isNull, ne, or } from "drizzle-orm"
import { Cause, Context, DateTime, Effect, Layer, Option, Schema } from "effect"
import { isSqlError } from "effect/sql/SqlError"
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core/errors"
import { Node, makeGlobalNode } from "@aicraft/util/effect/app-node"
import type { LayerNode } from "@aicraft/util/effect/layer-node"
import { Knowledge as KnowledgeSchema } from "@aicraft/schema/knowledge"
import { sharedEmbedder } from "#embedding"
import { Agent } from "./agent.js"
import { Database } from "./database/database.js"
import {
  KnowledgeChunkTable,
  KnowledgeDocumentTable,
  KnowledgeLibraryTable,
  ProjectKnowledgeTable,
} from "./knowledge/sql.js"
import { Location } from "./location.js"
import { LocationServiceMap } from "./location-service-map.js"
import { Model } from "./model.js"
import { Project } from "./project.js"
import { Session } from "./session.js"

// BGE's context is 512 tokens. A 1000-character Chinese chunk tokenizes to ~680 tokens, past the
// model window, so chunks stay near 700 characters (~475 tokens) and overlap proportionally.
const CHUNK_SIZE = 700

const CHUNK_OVERLAP = 70

/** Keep the prompt a small model sees bounded, no matter how large the library is. */
const SUMMARY_BUDGET = 12_000

const SUMMARY_DOCUMENT = 600

/** Enough for a preview pane; the stored text itself is never truncated. */
const MAX_DOCUMENT_READ = 200_000

const DEFAULT_LIMIT = 6

/** Rows read per page while scanning a library; the scan keeps only the best matches. */
const SCAN_BATCH = 512

const EMBED_BATCH = 128

const VECTOR_WEIGHT = 0.7

const LEXICAL_WEIGHT = 0.3

/** The memory subsystem's calibrated bge operating point; below it a vector hit is noise. */
const VECTOR_FLOOR = 0.4

/** A Project cannot search a library the server has no copy of. */
export class LibraryNotFoundError extends Schema.TaggedError<LibraryNotFoundError>()(
  "Knowledge.LibraryNotFoundError",
  {
    libraryID: Schema.String,
    message: Schema.String,
  },
) {}

export interface Interface {
  readonly list: () => Effect.Effect<ReadonlyArray<KnowledgeSchema.Info>>
  /** Stores the desktop copy of a library and rebuilds its deterministic index. */
  readonly sync: (libraryID: string, input: KnowledgeSchema.SyncInput) => Effect.Effect<KnowledgeSchema.Info>
  readonly remove: (libraryID: string) => Effect.Effect<void>
  /** The stored text of one document, for the desktop app's preview and export. */
  readonly read: (libraryID: string, path: string) => Effect.Effect<string>
  /** Deletes documents and their slices from a library, leaving the library itself. */
  readonly removeDocuments: (libraryID: string, paths: ReadonlyArray<string>) => Effect.Effect<void>
  /** Rebuilds the index the server already holds: missing vectors and the summary. */
  readonly reindex: (libraryID: string) => Effect.Effect<void>
  readonly assign: (input: {
    projectID: Project.ID
    libraryID: string
  }) => Effect.Effect<void, LibraryNotFoundError>
  readonly unassign: (input: {
    projectID: Project.ID
    libraryID: string
  }) => Effect.Effect<void, LibraryNotFoundError>
  readonly assigned: (projectID: Project.ID) => Effect.Effect<ReadonlyArray<KnowledgeSchema.Info>>
  /** Chunks from the libraries assigned to one Project, best match first. Omitting the Project searches every library. */
  readonly search: (input: {
    projectID?: Project.ID
    query: string
    limit?: number
  }) => Effect.Effect<ReadonlyArray<KnowledgeSchema.SearchHit>>
}

export class Service extends Context.Service<Service, Interface>()("@aicraft/Knowledge") {}

type LibraryRow = typeof KnowledgeLibraryTable.$inferSelect

const toInfo = (row: LibraryRow): KnowledgeSchema.Info => ({
  id: row.id,
  name: row.name,
  description: row.description ?? undefined,
  summary: row.summary ?? undefined,
  keywords: row.keywords ?? [],
  status: row.status,
  model: row.model ?? undefined,
  documentCount: row.document_count,
  chunkCount: row.chunk_count,
  indexedAt: row.indexed_at === null ? undefined : DateTime.makeUnsafe(row.indexed_at),
  time: { created: DateTime.makeUnsafe(row.time_created), updated: DateTime.makeUnsafe(row.time_updated) },
})

/** A deterministic, dependency-free hash: the same text always maps to the same chunk set. */
function hash(text: string) {
  let value = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 0x01000193)
  }
  return (value >>> 0).toString(16)
}

/**
 * Slices text on a paragraph or line boundary near the end of the window when one exists, so a code
 * block or table is less likely to be cut through the middle. Every slice still starts exactly
 * CHUNK_OVERLAP characters before the previous one ended, which is what lets `readText` rebuild the
 * document from its slices without storing the text twice.
 */
function chunks(text: string) {
  const characters = Array.from(text)
  if (characters.length === 0) return []
  const result: string[] = []
  let start = 0
  while (start < characters.length) {
    const limit = Math.min(start + CHUNK_SIZE, characters.length)
    const floor = start + Math.floor(CHUNK_SIZE / 2)
    let end = limit
    if (limit < characters.length) {
      for (let at = limit; at > floor; at--) {
        if (characters[at - 1] === "\n") {
          end = at
          break
        }
      }
    }
    result.push(characters.slice(start, end).join(""))
    if (end >= characters.length) break
    start = end - CHUNK_OVERLAP
  }
  return result
}

/** Rebuilds one document from its slices; every slice after the first repeats the overlap prefix. */
function joinChunks(texts: ReadonlyArray<string>) {
  return texts
    .map((text, index) => (index === 0 ? text : Array.from(text).slice(CHUNK_OVERLAP).join("")))
    .join("")
}

/** Latin words plus CJK bigrams, which is enough to rank passages without a tokenizer dependency. */
export function queryTokens(query: string) {
  const normalized = query.toLocaleLowerCase()
  const words = normalized.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1)
  const cjk = Array.from(normalized.replace(/[^\u3400-\u9fff]/gu, ""))
  const bigrams = cjk.flatMap((character, index) => {
    const next = cjk[index + 1]
    return next === undefined ? [] : [character + next]
  })
  return [...new Set([...words, ...bigrams])]
}

/** Vectors are L2-normalized by llama-server, so cosine is a dot product of Float32 blobs. */
function encodeVector(vector: readonly number[]) {
  return Buffer.from(Float32Array.from(vector).buffer)
}

function decodeVector(blob: Buffer | Uint8Array) {
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  const out = new Float32Array(Math.floor(view.byteLength / 4))

  for (let index = 0; index < out.length; index++) out[index] = view.getFloat32(index * 4, true)
  return out
}

function dot(left: readonly number[], right: Float32Array) {
  // A stale vector from a different embedding recipe has a different width. Comparing a prefix
  // would score it as a weak match instead of rejecting it, so an incompatible row is no vector.
  if (left.length !== right.length) return undefined
  let sum = 0
  for (let index = 0; index < left.length; index++) sum += left[index] * right[index]
  return sum
}

const Summary = Schema.Struct({
  summary: Schema.String,
  keywords: Schema.Array(Schema.String),
})

/** Small models often wrap JSON in a Markdown fence even when told not to. */
function stripFence(text: string) {
  const trimmed = text.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
  return fenced ? fenced[1] : trimmed
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const database = yield* Database.Service
    const db = database.db
    const scope = yield* Effect.scope
    const projects = yield* Project.Service
    const sessions = yield* Session.Service
    const locations = yield* LocationServiceMap.Service

    // An index run dies with the process, so a library left `indexing` can never finish. Marking it
    // failed stops the settings page polling and lets the next sync retry it.
    yield* db
      .update(KnowledgeLibraryTable)
      .set({ status: "failed" })
      .where(eq(KnowledgeLibraryTable.status, "indexing"))
      .run()
      .pipe(Effect.orDie)

    const lookup = (libraryID: string) =>
      db
        .select()
        .from(KnowledgeLibraryTable)
        .where(eq(KnowledgeLibraryTable.id, libraryID))
        .get()
        .pipe(Effect.orDie, Effect.map(Option.fromNullishOr))

    const find = (libraryID: string) =>
      lookup(libraryID).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.die(new Error(`Knowledge library ${libraryID} is missing`)),
            onSome: Effect.succeed,
          }),
        ),
      )

    const missing = (libraryID: string) =>
      Effect.fail(new LibraryNotFoundError({ libraryID, message: `Knowledge library not found: ${libraryID}` }))

    /** A free text model first; a paid default only when nothing free is enabled. */
    const summaryModel = Effect.fn("Knowledge.summaryModel")(function* (project: Project.Info) {
      return yield* Effect.scoped(
        Effect.gen(function* () {
          // The model catalog belongs to a Location, so borrow the assigned Project's own services.
          const context = yield* locations.contextEffect(Location.Ref.make({ directory: project.canonical }))
          const models = Context.get(context, Model.Service)
          const available = yield* models.available().pipe(Effect.provideContext(context))
          const free = available.find(
            (model) =>
              model.capabilities.input.some((item) => item.startsWith("text")) &&
              model.capabilities.output.some((item) => item.startsWith("text")) &&
              model.cost.length > 0 &&
              model.cost.every((cost) => cost.input === 0 && cost.output === 0),
          )
          if (free) return free
          return yield* models.default().pipe(Effect.provideContext(context))
        }),
      )
    })

    /** One document's stored slices, joined back into the text it was imported as. */
    const readText = (libraryID: string, path: string) =>
      db
        .select({ text: KnowledgeChunkTable.text })
        .from(KnowledgeChunkTable)
        .where(and(eq(KnowledgeChunkTable.library_id, libraryID), eq(KnowledgeChunkTable.path, path)))
        .orderBy(KnowledgeChunkTable.ordinal)
        .all()
        .pipe(
          Effect.orDie,
          Effect.map((rows) => joinChunks(rows.map((row) => row.text))),
        )

    /** The stored text of a library, in the shape an index run consumes. */
    const readBack = (libraryID: string) =>
      Effect.gen(function* () {
        const library = yield* find(libraryID)
        const documents = yield* db
          .select({
            path: KnowledgeDocumentTable.path,
            name: KnowledgeDocumentTable.name,
            kind: KnowledgeDocumentTable.kind,
            size: KnowledgeDocumentTable.size,
          })
          .from(KnowledgeDocumentTable)
          .where(eq(KnowledgeDocumentTable.library_id, libraryID))
          .all()
          .pipe(Effect.orDie)
        const withText = yield* Effect.forEach(documents, (document) =>
          readText(libraryID, document.path).pipe(Effect.map((text) => ({ ...document, text }))),
        )

        return { library, input: { name: library.name, description: library.description ?? undefined, documents: withText } }
      })

    const markReady = (libraryID: string) =>
      db
        .update(KnowledgeLibraryTable)
        .set({ status: "ready", indexed_at: Date.now(), time_updated: Date.now() })
        .where(eq(KnowledgeLibraryTable.id, libraryID))
        .run()
        .pipe(Effect.orDie)

    /** One hidden Session per index run, using the cheapest model available, removed afterwards. */
    const summarize = Effect.fn("Knowledge.summarize")(function* (
      libraryID: string,
      input: KnowledgeSchema.SyncInput,
      project: Project.Info,
    ) {
      const model = yield* summaryModel(project).pipe(Effect.catch(() => Effect.succeed(undefined)))
      if (!model) return false

      const documents = input.documents.slice(0, 24)
      const body = documents
        .map((document) => `## ${document.name} (${document.path})\n${document.text.slice(0, SUMMARY_DOCUMENT)}`)
        .join("\n\n")
        .slice(0, SUMMARY_BUDGET)

      const created = yield* sessions
        .create({
          location: { directory: project.canonical },
          agent: Agent.ID.make("knowledge"),
          model: { id: model.id, providerID: model.providerID },
          title: `Knowledge index: ${input.name}`,
        })
        .pipe(Effect.catch(() => Effect.succeed(undefined)))
      if (!created) return false

      const generated = yield* sessions
        .generate({
          sessionID: created.id,
          prompt: [
            `Library: ${input.name}`,
            input.description ? `Purpose: ${input.description}` : "",
            "Documents:",
            body,
            'Reply with JSON only: {"summary": "one or two sentences about what this library covers", "keywords": ["up to", "eight", "short", "terms"]}.',
          ]
            .filter(Boolean)
            .join("\n\n"),
        })
        .pipe(Effect.catch(() => Effect.succeed("")))

      yield* sessions.remove(created.id).pipe(Effect.catch(() => Effect.void))

      const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(Summary))(stripFence(generated))
      const written = Option.getOrUndefined(decoded)
      yield* db
        .update(KnowledgeLibraryTable)
        .set({
          status: "ready",
          model: `${model.providerID}/${model.id}`,
          indexed_at: Date.now(),
          time_updated: Date.now(),
          ...(written ? { summary: written.summary, keywords: written.keywords.slice(0, 8) } : {}),
        })
        .where(eq(KnowledgeLibraryTable.id, libraryID))
        .run()
        .pipe(Effect.orDie)

      return true
    })

    /**
     * Fills vectors for chunks the index has not embedded yet. `ensureEmbedder` is the process-wide
     * runtime owner, so knowledge starts the server on its own when memory's plugin never ran;
     * no runtime configured at all leaves the lexical channel in charge — the designed fallback.
     */
    const embedChunks = Effect.fn("Knowledge.embedChunks")(function* (libraryID: string) {
      const embedder = yield* Effect.tryPromise(() => sharedEmbedder()).pipe(
        Effect.catch(() => Effect.succeed(undefined)),
      )
      if (!embedder) return


      while (true) {
        const pending = yield* db
          .select({ id: KnowledgeChunkTable.id, text: KnowledgeChunkTable.text })
          .from(KnowledgeChunkTable)
          .where(
            and(
              eq(KnowledgeChunkTable.library_id, libraryID),
              or(isNull(KnowledgeChunkTable.embedding), ne(KnowledgeChunkTable.embed_version, embedder.version)),
            ),
          )
          .limit(EMBED_BATCH)
          .all()
          .pipe(Effect.orDie)

        if (pending.length === 0) return
        const vectors = yield* Effect.tryPromise(() => embedder.embedAll(pending.map((row) => row.text))).pipe(
          Effect.catch(() => Effect.succeed(undefined)),
        )
        if (!vectors) return

        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              for (const [index, row] of pending.entries()) {
                const vector = vectors[index]
                if (!vector) continue
                yield* tx
                  .update(KnowledgeChunkTable)
                  .set({ embedding: encodeVector(vector), embed_version: embedder.version })
                  .where(eq(KnowledgeChunkTable.id, row.id))
                  .run()
              }
            }),
          )
          .pipe(Effect.orDie)
      }
    })

    /**
     * Runs in the background after content changes or a first assignment. A library with no assigned
     * Project still indexes its chunks, so a later assignment only adds the summary.
     */
    const index = Effect.fn("Knowledge.index")(function* (libraryID: string) {
      yield* embedChunks(libraryID)
      const linked = yield* db
        .select({ projectID: ProjectKnowledgeTable.project_id })
        .from(ProjectKnowledgeTable)
        .where(eq(ProjectKnowledgeTable.library_id, libraryID))
        .all()
        .pipe(Effect.orDie)
      const project =
        linked.length === 0
          ? undefined
          : yield* projects.get(linked[0].projectID).pipe(Effect.catch(() => Effect.succeed(undefined)))
      if (!project) {
        yield* markReady(libraryID)
        return
      }

      const { input } = yield* readBack(libraryID)
      const indexed = yield* summarize(libraryID, input, project).pipe(
        Effect.catch(() => Effect.succeed(false)),
      )
      // Slices are searchable without a summary. A model that is missing, offline, or too slow must
      // not report the library as failed when its index is already usable.
      if (!indexed) yield* markReady(libraryID)
    })

    return Service.of({
      list: Effect.fn("Knowledge.list")(function* () {
        const rows = yield* db.select().from(KnowledgeLibraryTable).all().pipe(Effect.orDie)
        return rows.map(toInfo)
      }),
      /**
       * Merges the documents the desktop app just read into the library. The app keeps no local copy
       * of the text, so it can only send what changed; documents missing from the payload stay where
       * they are and leave through `removeDocuments`.
       */
      sync: Effect.fn("Knowledge.sync")(function* (libraryID, input) {
        const now = Date.now()
        const existing = yield* lookup(libraryID)
        const known = yield* db
          .select({ path: KnowledgeDocumentTable.path, hash: KnowledgeDocumentTable.hash })
          .from(KnowledgeDocumentTable)
          .where(eq(KnowledgeDocumentTable.library_id, libraryID))
          .all()
          .pipe(Effect.orDie)
        const stored = yield* db
          .select({ path: KnowledgeChunkTable.path })
          .from(KnowledgeChunkTable)
          .where(eq(KnowledgeChunkTable.library_id, libraryID))
          .all()
          .pipe(Effect.orDie)
        const knownHashes = new Map(known.map((row) => [row.path, row.hash]))
        const slices = new Map<string, number>()
        for (const row of stored) slices.set(row.path, (slices.get(row.path) ?? 0) + 1)

        const documents = input.documents.map((document) => ({
          row: {
            library_id: libraryID,
            path: document.path,
            name: document.name,
            kind: document.kind,
            size: document.size,
            hash: hash(document.text),
          },
          pieces: chunks(document.text).map((text, ordinal) => ({
            library_id: libraryID,
            path: document.path,
            ordinal,
            text,
          })),
        }))

        // A document is rewritten when its text changed, or when it was sliced at an older size and
        // its stored slices no longer match. Everything else keeps its embeddings.
        const rebuild = documents.filter(
          (document) =>
            knownHashes.get(document.row.path) !== document.row.hash ||
            slices.get(document.row.path) !== document.pieces.length,
        )
        // An unchanged library keeps the status it reached; a retried failure runs the index again.
        const retry = Option.match(existing, {
          onNone: () => false,
          onSome: (row) => row.status === "failed",
        })

        yield* db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx
              .insert(KnowledgeLibraryTable)
              .values({
                id: libraryID,
                name: input.name,
                description: input.description ?? null,
                keywords: [],
                status: "indexing",
                document_count: 0,
                chunk_count: 0,
                time_created: now,
                time_updated: now,
              })
              .onConflictDoUpdate({
                target: KnowledgeLibraryTable.id,
                set: { name: input.name, description: input.description ?? null, time_updated: now },
              })
              .run()
            for (const document of rebuild) {
              yield* tx
                .insert(KnowledgeDocumentTable)
                .values(document.row)
                .onConflictDoUpdate({
                  target: [KnowledgeDocumentTable.library_id, KnowledgeDocumentTable.path],
                  set: {
                    name: document.row.name,
                    kind: document.row.kind,
                    size: document.row.size,
                    hash: document.row.hash,
                  },
                })
                .run()
              yield* tx
                .delete(KnowledgeChunkTable)
                .where(
                  and(
                    eq(KnowledgeChunkTable.library_id, libraryID),
                    eq(KnowledgeChunkTable.path, document.row.path),
                  ),
                )
                .run()
              if (document.pieces.length > 0) yield* tx.insert(KnowledgeChunkTable).values(document.pieces).run()
            }
            const kept = yield* tx
              .select({ path: KnowledgeDocumentTable.path })
              .from(KnowledgeDocumentTable)
              .where(eq(KnowledgeDocumentTable.library_id, libraryID))
              .all()
            const sliced = yield* tx
              .select({ id: KnowledgeChunkTable.id })
              .from(KnowledgeChunkTable)
              .where(eq(KnowledgeChunkTable.library_id, libraryID))
              .all()
            const status: KnowledgeSchema.Status =
              kept.length === 0
                ? "empty"
                : rebuild.length > 0
                  ? "indexing"
                  : Option.match(existing, {
                      onNone: () => "ready" as const,
                      onSome: (row) => row.status,
                    })
            yield* tx
              .update(KnowledgeLibraryTable)
              .set({ document_count: kept.length, chunk_count: sliced.length, status, time_updated: now })
              .where(eq(KnowledgeLibraryTable.id, libraryID))
              .run()
          }),
        ).pipe(Effect.orDie)

        // Indexing continues after the upload returns, on the service's process lifetime.
        if (rebuild.length > 0 || retry) yield* index(libraryID).pipe(Effect.forkIn(scope), Effect.asVoid)

        return toInfo(yield* find(libraryID))
      }),
      /** One stored document's text; the server is the only place it exists. */
      read: Effect.fn("Knowledge.read")(function* (libraryID: string, path: string) {
        const text = yield* readText(libraryID, path)
        return text.slice(0, MAX_DOCUMENT_READ)
      }),
      /** Drops documents and their slices. The desktop app removes the same entries from its index. */
      removeDocuments: Effect.fn("Knowledge.removeDocuments")(function* (
        libraryID: string,
        paths: ReadonlyArray<string>,
      ) {
        if (paths.length === 0) return
        yield* db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx
              .delete(KnowledgeChunkTable)
              .where(and(eq(KnowledgeChunkTable.library_id, libraryID), inArray(KnowledgeChunkTable.path, paths)))
              .run()
            yield* tx
              .delete(KnowledgeDocumentTable)
              .where(and(eq(KnowledgeDocumentTable.library_id, libraryID), inArray(KnowledgeDocumentTable.path, paths)))
              .run()
            const documents = yield* tx
              .select({ path: KnowledgeDocumentTable.path })
              .from(KnowledgeDocumentTable)
              .where(eq(KnowledgeDocumentTable.library_id, libraryID))
              .all()
            const slices = yield* tx
              .select({ id: KnowledgeChunkTable.id })
              .from(KnowledgeChunkTable)
              .where(eq(KnowledgeChunkTable.library_id, libraryID))
              .all()
            yield* tx
              .update(KnowledgeLibraryTable)
              .set({
                document_count: documents.length,
                chunk_count: slices.length,
                status: documents.length === 0 ? "empty" : "ready",
                time_updated: Date.now(),
              })
              .where(eq(KnowledgeLibraryTable.id, libraryID))
              .run()
          }),
        ).pipe(Effect.orDie)
      }),
      remove: Effect.fn("Knowledge.remove")(function* (libraryID) {
        yield* db.delete(KnowledgeLibraryTable).where(eq(KnowledgeLibraryTable.id, libraryID)).run().pipe(Effect.orDie)
      }),
      /** Rebuilds what the stored documents already allow: missing vectors and the summary. */
      reindex: Effect.fn("Knowledge.reindex")(function* (libraryID: string) {
        const row = yield* lookup(libraryID)
        if (Option.isNone(row)) return
        yield* db
          .update(KnowledgeLibraryTable)
          .set({ status: "indexing", time_updated: Date.now() })
          .where(eq(KnowledgeLibraryTable.id, libraryID))
          .run()
          .pipe(Effect.orDie)
        yield* index(libraryID).pipe(Effect.forkIn(scope), Effect.asVoid)
      }),
      assign: Effect.fn("Knowledge.assign")(function* (input) {
        yield* db
          .insert(ProjectKnowledgeTable)
          .values({ project_id: input.projectID, library_id: input.libraryID, time_created: Date.now() })
          .onConflictDoNothing()
          .run()
          .pipe(
            // project_knowledge references the Project and the library; a library the desktop app never synced is the
            // caller's mistake, while a missing Project is a server-side inconsistency.
            Effect.catchIf(isForeignKeyViolation, () =>
              lookup(input.libraryID).pipe(
                Effect.flatMap(
                  Option.match({
                    onNone: () => missing(input.libraryID),
                    onSome: () => Effect.die(new Error(`Project ${input.projectID} is missing`)),
                  }),
                ),
              ),
            ),
            Effect.catchTag("EffectDrizzleQueryError", (error) => Effect.die(error)),
          )

        // A library synced before anyone assigned it has chunks but no summary; assignment adds that context.
        const row = yield* lookup(input.libraryID)
        if (Option.isSome(row) && row.value.document_count > 0 && (!row.value.indexed_at || !row.value.model))
          yield* index(input.libraryID).pipe(Effect.forkIn(scope), Effect.asVoid)
      }),
      unassign: Effect.fn("Knowledge.unassign")(function* (input) {
        const row = yield* lookup(input.libraryID)
        if (Option.isNone(row)) return yield* missing(input.libraryID)
        yield* db
          .delete(ProjectKnowledgeTable)
          .where(
            and(
              eq(ProjectKnowledgeTable.project_id, input.projectID),
              eq(ProjectKnowledgeTable.library_id, input.libraryID),
            ),
          )
          .run()
          .pipe(Effect.orDie)
      }),
      assigned: Effect.fn("Knowledge.assigned")(function* (projectID) {
        const rows = yield* db
          .select({ library: KnowledgeLibraryTable })
          .from(ProjectKnowledgeTable)
          .innerJoin(
            KnowledgeLibraryTable,
            eq(KnowledgeLibraryTable.id, ProjectKnowledgeTable.library_id),
          )
          .where(eq(ProjectKnowledgeTable.project_id, projectID))
          .all()
          .pipe(Effect.orDie)
        return rows.map((row) => toInfo(row.library))
      }),
      search: Effect.fn("Knowledge.search")(function* (input) {
        const query = input.query.trim()
        const tokens = queryTokens(query)
        if (query.length === 0) return []
        const libraryIDs = input.projectID
          ? yield* db
              .select({ libraryID: ProjectKnowledgeTable.library_id })
              .from(ProjectKnowledgeTable)
              .where(eq(ProjectKnowledgeTable.project_id, input.projectID))
              .all()
              .pipe(Effect.orDie)
          : yield* db
              .select({ libraryID: KnowledgeLibraryTable.id })
              .from(KnowledgeLibraryTable)
              .all()
              .pipe(Effect.orDie)
        if (libraryIDs.length === 0) return []

        const ids = libraryIDs.map((row) => row.libraryID)

        // The vector channel is a shared client: no runtime at all simply means lexical.
        const embedder = yield* Effect.tryPromise(() => sharedEmbedder()).pipe(
          Effect.catch(() => Effect.succeed(undefined)),
        )
        const queryVector = embedder
          ? yield* Effect.tryPromise(() => embedder.embed(query)).pipe(Effect.catch(() => Effect.succeed(undefined)))
          : undefined

        const limit = Math.min(Math.max(input.limit ?? DEFAULT_LIMIT, 1), 20)
        // Every chunk is a candidate. A fixed LIMIT made everything past an arbitrary row
        // permanently unsearchable, so the walk pages through the libraries in id order and keeps
        // only the best matches, never the whole table.
        const best: Array<KnowledgeSchema.SearchHit> = []
        const keep = (score: number, make: () => Omit<KnowledgeSchema.SearchHit, "score">) => {
          if (best.length === limit && score <= best[best.length - 1]!.score) return
          const at = best.findIndex((entry) => entry.score < score)
          const next = { ...make(), score }
          if (at === -1) best.push(next)
          else best.splice(at, 0, next)
          if (best.length > limit) best.pop()
        }

        let cursor: number | undefined
        while (true) {
          const rows = yield* db
            .select({
              id: KnowledgeChunkTable.id,
              libraryID: KnowledgeChunkTable.library_id,
              path: KnowledgeChunkTable.path,
              ordinal: KnowledgeChunkTable.ordinal,
              text: KnowledgeChunkTable.text,
              embedding: KnowledgeChunkTable.embedding,
              embed_version: KnowledgeChunkTable.embed_version,
              libraryName: KnowledgeLibraryTable.name,
              documentName: KnowledgeDocumentTable.name,
            })
            .from(KnowledgeChunkTable)
            .innerJoin(KnowledgeLibraryTable, eq(KnowledgeLibraryTable.id, KnowledgeChunkTable.library_id))
            .leftJoin(
              KnowledgeDocumentTable,
              and(
                eq(KnowledgeDocumentTable.library_id, KnowledgeChunkTable.library_id),
                eq(KnowledgeDocumentTable.path, KnowledgeChunkTable.path),
              ),
            )
            .where(
              cursor === undefined
                ? inArray(KnowledgeChunkTable.library_id, ids)
                : and(inArray(KnowledgeChunkTable.library_id, ids), gt(KnowledgeChunkTable.id, cursor)),
            )
            .orderBy(KnowledgeChunkTable.id)
            .limit(SCAN_BATCH)
            .all()
            .pipe(Effect.orDie)

          for (const row of rows) {
            const lower = row.text.toLocaleLowerCase()
            const name = row.documentName ?? row.path.split("/").pop() ?? row.path
            const hits = tokens.reduce((total, token) => total + (lower.includes(token) ? 1 : 0), 0)
            const matches = hits + (tokens.length > 0 && name.toLocaleLowerCase().includes(tokens[0] ?? "") ? 1 : 0)
            const lexical = tokens.length === 0 ? 0 : hits / tokens.length
            const vector =
              queryVector && row.embedding && row.embed_version === embedder?.version
                ? dot(queryVector, decodeVector(row.embedding))
                : undefined

            if (matches === 0 && (vector === undefined || vector < VECTOR_FLOOR)) continue
            keep(
              vector === undefined ? lexical : VECTOR_WEIGHT * Math.max(0, Math.min(1, vector)) + LEXICAL_WEIGHT * lexical,
              () => ({
                libraryID: row.libraryID,
                libraryName: row.libraryName,
                path: row.path,
                name,
                ordinal: row.ordinal,
                text: row.text,
              }),
            )
          }

          if (rows.length < SCAN_BATCH) break
          cursor = rows[rows.length - 1]!.id
        }

        return best
      }),
    })
  }),
)

export const node: LayerNode.Provider<Service, never, typeof Node.tags.values.global> = makeGlobalNode({
  service: Service,
  layer,
  deps: [Database.node, Project.node, Session.node, LocationServiceMap.node],
})

// A missing library only reaches us as SQLite's foreign key failure, which also covers a missing Project.
const isForeignKeyViolation = (error: EffectDrizzleQueryError) => {
  const cause = Cause.isCause(error.cause) ? Cause.squash(error.cause) : error.cause
  if (!isSqlError(cause) || cause.reason._tag !== "ConstraintError") return false
  return cause.reason.cause instanceof Error && cause.reason.cause.message.includes("FOREIGN KEY")
}
