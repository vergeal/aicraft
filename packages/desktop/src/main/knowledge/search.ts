export * as KnowledgeSearch from "./search.js"

import { DatabaseSync } from "node:sqlite"
import { RECIPE } from "@aicraft/bge"
import { queryTokens } from "./tokens"
import { probe } from "./embed"

/**
 * Local retrieval over the chunks this module stores. The vector channel is the memory sidecar's
 * resident llama-server (bge-small-zh-v1.5); the desktop main process never spawns it — the
 * sidecar owns that — so absence degrades to lexical scoring, the same designed fallback the
 * server index has. Vectors are L2-normalized server-side, so cosine is a dot product.
 */

const CHUNK_SIZE = 1000

const CHUNK_OVERLAP = 100

const EMBED_BATCH = 16

const EMBED_VERSION = RECIPE

const DEFAULT_LIMIT = 8

const MAX_LIMIT = 20

export type LocalHit = {
  libraryID: string
  path: string
  name: string
  ordinal: number
  text: string
  score: number
}

export type SearchResult = {
  /** `vector` means the embedding sidecar answered; `lexical` is the designed fallback. UI labels it. */
  mode: "vector" | "lexical"
  hits: LocalHit[]
}

/** Same cut as the server index: characters, not bytes, with an overlap. */
function chunkText(text: string) {
  const characters = Array.from(text)
  if (characters.length === 0) return []
  const result: string[] = []
  let start = 0
  while (start < characters.length) {
    result.push(characters.slice(start, start + CHUNK_SIZE).join(""))
    if (start + CHUNK_SIZE >= characters.length) break
    start += CHUNK_SIZE - CHUNK_OVERLAP
  }
  return result
}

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
  let sum = 0

  for (let index = 0; index < Math.min(left.length, right.length); index++) sum += left[index] * right[index]
  return sum
}

type ChunkRow = {
  library_id: string
  path: string
  ordinal: number
  text: string
  embedding: Buffer | null
  name: string | null
}

export function createSearchIndex(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_chunk (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      library_id TEXT NOT NULL,
      path TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      text TEXT NOT NULL,
      embedding BLOB,
      embed_version TEXT
    )
  `)
  db.exec("CREATE INDEX IF NOT EXISTS knowledge_chunk_scope_idx ON knowledge_chunk (library_id, path)")

  const dropFile = db.prepare("DELETE FROM knowledge_chunk WHERE library_id = ? AND path = ?")
  const insertChunk = db.prepare(
    "INSERT INTO knowledge_chunk (library_id, path, ordinal, text, embedding, embed_version) VALUES (?, ?, ?, ?, ?, ?)",
  )
  const selectScope = db.prepare(`
    SELECT c.library_id, c.path, c.ordinal, c.text, c.embedding, f.name AS name
    FROM knowledge_chunk c
    LEFT JOIN knowledge_file f ON f.library_id = c.library_id AND f.path = c.path
    WHERE (? IS NULL OR c.library_id = ?)
  `)
  const selectPending = db.prepare(
    "SELECT id, text FROM knowledge_chunk WHERE embedding IS NULL AND embed_version IS NULL LIMIT ?",
  )
  const updateEmbedding = db.prepare("UPDATE knowledge_chunk SET embedding = ?, embed_version = ? WHERE id = ?")
  const countPending = db.prepare("SELECT COUNT(*) AS n FROM knowledge_chunk WHERE embedding IS NULL")

  return {
    /** Chunks and embeds the documents an import kept. Never throws: a failed index must not fail the import. */
    indexDocuments: async (
      libraryID: string,
      documents: ReadonlyArray<{ entry: { path: string }; content: string }>,
    ) => {
      let embedded = 0
      let deferred = 0

      try {
        const embedder = await probe()

        for (const document of documents) {
          dropFile.run(libraryID, document.entry.path)
          const pieces = chunkText(document.content)

          if (pieces.length === 0) continue
          let vectors: readonly (readonly number[])[] | undefined

          if (embedder) {
            try {
              vectors = await embedder.embedAll(pieces)
            } catch {
              vectors = undefined
            }
          }

          db.exec("BEGIN")
          try {
            pieces.forEach((text, ordinal) => {
              const vector = vectors?.[ordinal]

              insertChunk.run(
                libraryID,
                document.entry.path,
                ordinal,
                text,
                vector ? encodeVector(vector) : null,
                vector ? EMBED_VERSION : null,
              )
            })
            db.exec("COMMIT")
          } catch (error) {
            db.exec("ROLLBACK")
            throw error
          }

          if (vectors) embedded += pieces.length
          else deferred += pieces.length
        }
      } catch {
        // Storage or embedding trouble stays local to the index; the import already committed.
      }
      return { embedded, deferred }
    },

    dropFiles: (libraryID: string, paths: ReadonlyArray<string>) => {
      for (const path of paths) dropFile.run(libraryID, path)
    },

    search: async (input: { query: string; libraryID?: string; limit?: number }): Promise<SearchResult> => {
      const query = input.query.trim()
      const tokens = queryTokens(query)
      const embedder = await probe()
      const rows = selectScope.all(input.libraryID ?? null, input.libraryID ?? null) as ChunkRow[]

      if (rows.length === 0 || (!tokens.length && !embedder)) return { mode: embedder ? "vector" : "lexical", hits: [] }

      let queryVector: readonly number[] | undefined

      if (embedder && query) {
        try {
          queryVector = await embedder.embed(query)
        } catch {
          queryVector = undefined
        }
      }

      const limit = Math.min(Math.max(input.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT)
      const scored = rows.map((row) => {
        const lower = row.text.toLocaleLowerCase()
        const lexical = tokens.reduce((total, token) => (lower.includes(token) ? total + 1 : total), 0)
        const lexicalScore = tokens.length ? lexical / tokens.length : 0
        const vectorScore = queryVector && row.embedding ? dot(queryVector, decodeVector(row.embedding)) : undefined
        // When both channels answer, the vector leads and lexical breaks ties; otherwise whichever exists.
        const score =
          vectorScore === undefined
            ? lexicalScore
            : 0.7 * Math.max(0, Math.min(1, vectorScore)) + 0.3 * lexicalScore

        return {
          libraryID: row.library_id,
          path: row.path,
          name: row.name ?? row.path,
          ordinal: row.ordinal,
          text: row.text.slice(0, 1200),
          score: Math.round(score * 100) / 100,
        }
      })

      return {
        mode: queryVector ? "vector" : "lexical",
        hits: scored.sort((left, right) => right.score - left.score).slice(0, limit),
      }
    },

    status: async () => ({
      ready: Boolean(await probe()),
      pending: (countPending.get() as { n: number }).n,
    }),

    /** Embeds the chunks an import deferred. Partial progress is kept; a dead sidecar aborts the pass. */
    buildPending: async () => {
      const embedder = await probe()

      if (!embedder) return { embedded: 0 }
      let embedded = 0

      try {
        while (true) {
          const rows = selectPending.all(EMBED_BATCH * 8) as Array<{ id: number; text: string }>

          if (rows.length === 0) break
          const vectors = await embedder.embedAll(rows.map((row) => row.text))

          rows.forEach((row, index) => {
            const vector = vectors[index]

            if (vector) updateEmbedding.run(encodeVector(vector), EMBED_VERSION, row.id)
          })
          embedded += rows.length
        }
      } catch {
        // The sidecar can disappear mid-pass; what got embedded stays embedded.
      }
      return { embedded }
    },
  }
}
