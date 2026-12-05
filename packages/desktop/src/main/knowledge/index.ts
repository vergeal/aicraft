export * as DesktopKnowledge from "./index"

import { DatabaseSync } from "node:sqlite"
import { app } from "electron"
import { Context, Effect, FileSystem, Layer, Path, Schema } from "effect"
import { KnowledgeDiscard, KnowledgeFileEntry } from "../../shared/ipc-rpc/knowledge"
import { selectNewDocuments, type KnownDocument } from "./dedupe"
import { scanFiles } from "./scan"
import { identify } from "./similarity"

/** Enough opening text to describe a library without shipping whole documents around. */
const MAX_EXCERPTS = 40

const EXCERPT_LENGTH = 240

export type KnowledgeFileExcerpt = { path: string; excerpt: string }

type FileEntry = Schema.Schema.Type<typeof KnowledgeFileEntry>

type Discard = Schema.Schema.Type<typeof KnowledgeDiscard>

export type ImportProgress = {
  stage: "scan" | "convert" | "dedupe" | "done"
  /** Folder being walked, or the document being read. */
  current: string
  processed: number
  total: number
  kept: number
  duplicates: number
  similar: number
  skipped: number
}

export type ImportRequest = {
  libraryID: string
  /** Folders and files chosen in any mix; they are read, never written to. */
  paths: ReadonlyArray<string>
}

export type Interface = ReturnType<typeof make>

export class Service extends Context.Service<Service, Interface>()("opencode/desktop/DesktopKnowledge") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const db = openDatabase(path.join(app.getPath("userData"), "knowledge.db"))

    return Service.of(make(fs, path, db))
  }),
)

/**
 * The local index of what a library holds: paths, names and content identities, never the text.
 * The server owns the documents, so the desktop app keeps only enough to list the library and to
 * skip content it already imported. Deleting an entry here never touches the imported folder.
 */
function openDatabase(file: string) {
  const db = new DatabaseSync(file)
  const columns = db
    .prepare("SELECT name FROM pragma_table_info('knowledge_file')")
    .all()
    .map((row) => (row as { name: string }).name)

  if (columns.length > 0 && !columns.includes("hash")) {
    db.exec("DROP TABLE knowledge_file")
    columns.length = 0
  }
  // An older install kept the converted text here too. The server is the only copy now, so the
  // column goes: nothing reads it, and leaving it would be a second copy that silently drifts.
  if (columns.length > 0 && columns.includes("content")) db.exec("ALTER TABLE knowledge_file DROP COLUMN content")
  // Rows written before this column existed are assumed uploaded: they were imported under the old
  // flow, which never marked them. Only new and re-read documents need the retry.
  if (columns.length > 0 && !columns.includes("synced_at")) {
    db.exec("ALTER TABLE knowledge_file ADD COLUMN synced_at INTEGER")
    db.exec("UPDATE knowledge_file SET synced_at = created_at WHERE synced_at IS NULL")
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_file (
      library_id TEXT NOT NULL,
      path TEXT NOT NULL,
      name TEXT NOT NULL,
      size INTEGER NOT NULL,
      kind TEXT NOT NULL,
      root TEXT NOT NULL,
      source TEXT NOT NULL,
      hash TEXT NOT NULL,
      signature TEXT NOT NULL,
      length INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      synced_at INTEGER,
      PRIMARY KEY (library_id, path)
    )
  `)

  return db
}

function make(fs: FileSystem.FileSystem, path: Path.Path, db: DatabaseSync) {
  const insertFile = db.prepare(`
    INSERT INTO knowledge_file
      (library_id, path, name, size, kind, root, source, hash, signature, length, created_at, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(library_id, path) DO UPDATE SET
      name = excluded.name,
      size = excluded.size,
      kind = excluded.kind,
      root = excluded.root,
      source = excluded.source,
      hash = excluded.hash,
      signature = excluded.signature,
      length = excluded.length,
      synced_at = CASE
        WHEN knowledge_file.hash = excluded.hash THEN knowledge_file.synced_at
        ELSE NULL
      END
  `)
  const deleteFile = db.prepare("DELETE FROM knowledge_file WHERE library_id = ? AND path = ?")
  const selectIdentities = db.prepare(
    "SELECT path, hash, signature, length, synced_at FROM knowledge_file WHERE library_id = ?",
  )
  const markSyncedStatement = db.prepare(
    "UPDATE knowledge_file SET synced_at = ? WHERE library_id = ? AND path = ?",
  )
  const selectEntries = db.prepare(
    "SELECT path, name, size, kind, root, source FROM knowledge_file WHERE library_id = ? ORDER BY path",
  )

  /** Imports run in this process, so a library can report one that outlived the window that started it. */
  const running = new Map<string, ImportProgress>()

  return {
    /**
     * Imports folders and files into a library: documents are converted to Markdown, stored in the
     * library itself, and skipped when the library already holds the same content — exactly or as a
     * near-duplicate of an earlier document. Importing again adds only what is new.
     */
    importPaths: (request: ImportRequest, onProgress?: (progress: ImportProgress) => Effect.Effect<void>) => {
      // Progress is tracked in this process, not only streamed to the window that asked: the user may
      // leave the workspace while the import keeps running and come back to watch it finish.
      const report = (progress: ImportProgress) => {
        running.set(request.libraryID, progress)

        return onProgress ? onProgress(progress) : Effect.void
      }

      return Effect.gen(function* () {
        const stats = { scanned: 0, kept: 0, duplicates: 0, similar: 0, skipped: 0 }

        // SAFETY: `selectIdentities` is prepared from the statement right above, and its SELECT
        // lists exactly these five columns, so every row has the shape the query describes.
        const identities: Array<{
          path: string
          hash: string
          signature: string
          length: number
          synced_at: number | null
        }> = yield* Effect.sync(() => selectIdentities.all(request.libraryID) as typeof identities)

        const known: Array<KnownDocument> = identities.map((row) => ({
          path: row.path,
          hash: row.hash,
          signature: row.signature,
          length: Number(row.length),
        }))

        // A document whose upload never reached the server is re-read on the next import even
        // though its content is already known here; otherwise it could never be uploaded again.
        const unsynced = new Set(identities.flatMap((row) => (row.synced_at === null ? [row.path] : [])))

        yield* report({ stage: "scan", current: "", processed: 0, total: 0, ...stats })

        const scanned = yield* scanFiles(request, {
          onProgress: (progress) =>
            report({
              stage: progress.stage === "scan" ? "scan" : "convert",
              current: progress.current,
              processed: progress.processed,
              total: progress.total,
              kept: stats.kept,
              duplicates: stats.duplicates,
              similar: stats.similar,
              skipped: stats.skipped,
            }),
        })

        stats.scanned = scanned.stats.scanned
        stats.skipped = scanned.stats.skipped

        yield* report({
          stage: "dedupe",
          current: "",
          processed: scanned.documents.length,
          total: scanned.documents.length,
          ...stats,
        })

        const selection = selectNewDocuments(scanned.documents, known)
        stats.duplicates = selection.duplicates.length
        stats.similar = selection.similar.length
        stats.kept = selection.kept.length
        const keptPaths = new Set(selection.kept.map((document) => document.path))
        const rescan = scanned.documents.filter(
          (document) => unsynced.has(document.path) && !keptPaths.has(document.path),
        )
        // Kept documents are new to the library; rescanned ones were imported before but never
        // uploaded. Both go to the server, which merges them by content.
        const uploading = [...selection.kept, ...rescan]

        // Everything the import left out, with enough detail to explain each decision.
        const discards: Array<Discard> = [
          ...scanned.skipped.map((file) => ({ reason: file.reason, path: file.path, name: file.name })),
          ...selection.duplicates.map((file) => ({
            reason: "duplicate" as const,
            path: file.source,
            name: file.name,
            matched: file.matched,
          })),
          ...selection.similar.map((file) => ({
            reason: "similar" as const,
            path: file.source,
            name: file.name,
            matched: file.matched,
          })),
        ]

        const kept: Array<{ entry: FileEntry; content: string }> = selection.kept.map((document) => ({
          entry: {
            path: document.path,
            name: document.name,
            size: document.size,
            kind: document.kind,
            root: document.root,
            source: document.source,
          },
          content: document.content,
        }))
        const excerpts: Array<KnowledgeFileExcerpt> = kept
          .slice(0, MAX_EXCERPTS)
          .map((file) => ({ path: file.entry.path, excerpt: excerptOf(file.content) }))

        yield* Effect.sync(() => {
          db.exec("BEGIN")

          try {
            const now = Date.now()
            // A re-read document may have changed since it was first imported; its row keeps the
            // identity of the text that is actually uploaded, not the stale one it replaced.
            for (const file of uploading) {
              const identity = identify(file.content)
              insertFile.run(
                request.libraryID,
                file.path,
                file.name,
                file.size,
                file.kind,
                file.root,
                file.source,
                identity.hash,
                identity.signature,
                identity.length,
                now,
              )
            }
            db.exec("COMMIT")
          } catch (error) {
            db.exec("ROLLBACK")
            throw error
          }
        })

        yield* report({
          stage: "done",
          current: "",
          processed: scanned.documents.length,
          total: scanned.documents.length,
          ...stats,
        })

        return {
          files: kept.map((file) => file.entry),
          // Handed to the renderer once, for the upload; the text is not written to this database.
          documents: uploading.map((file) => ({
            path: file.path,
            name: file.name,
            kind: file.kind,
            size: file.size,
            text: file.content,
          })),
          stats,
          excerpts,
          discards,
        }
      }).pipe(Effect.ensuring(Effect.sync(() => running.delete(request.libraryID))))
    },
    /** Drops library entries. The imported folder keeps every file it had. */
    deleteFiles: (libraryID: string, paths: ReadonlyArray<string>) =>
      Effect.sync(() => {
        db.exec("BEGIN")

        try {
          for (const file of paths) deleteFile.run(libraryID, file)
          db.exec("COMMIT")
        } catch (error) {
          db.exec("ROLLBACK")
          throw error
        }

        return {}
      }),
    /** Records that these documents reached the server, so a later import skips re-uploading them. */
    markSynced: (libraryID: string, paths: ReadonlyArray<string>) =>
      Effect.sync(() => {
        if (paths.length === 0) return {}

        db.exec("BEGIN")

        try {
          const now = Date.now()
          for (const path of paths) markSyncedStatement.run(now, libraryID, path)
          db.exec("COMMIT")
        } catch (error) {
          db.exec("ROLLBACK")
          throw error
        }

        return {}
      }),
    /** Library entries without their text, so a reopened workspace can show what is already stored. */
    entries: (libraryID: string) => Effect.sync(() => selectEntries.all(libraryID) as Array<FileEntry>),
    /** The import still running for a library, or null once it finished. */
    status: (libraryID: string) =>
      Effect.sync(() => {
        const progress = running.get(libraryID)

        return progress ? { ...progress, libraryID } : null
      }),
  }
}

function excerptOf(text: string) {
  return text
    .replace(/[#>*_`|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, EXCERPT_LENGTH)
}
