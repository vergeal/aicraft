export * as DesktopKnowledge from "./index"

import { Context, Effect, Layer, Schema } from "effect"
import { KnowledgeDiscard } from "../../shared/ipc-rpc/knowledge"
import { selectNewDocuments, type KnownDocument } from "./dedupe"
import { scanFiles } from "./scan"
import { identify } from "./similarity"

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
  /** What the server already holds, so this process keeps no index of its own. */
  known: ReadonlyArray<KnownDocument>
}

export type Interface = ReturnType<typeof make>

export class Service extends Context.Service<Service, Interface>()("opencode/desktop/DesktopKnowledge") {}

export const layer = Effect.sync(() => Service.of(make())).pipe(Layer.effect(Service))


/**
 * Reads the chosen files and converts them to Markdown. The text is handed straight to the caller,
 * which uploads it to the server; this process stores nothing, so it can only compare against the
 * identities the caller passes in.
 */
function make() {
  /** Imports run in this process, so a library can report one that outlived the window that started it. */
  const running = new Map<string, ImportProgress>()

  return {
    importPaths: (request: ImportRequest, onProgress?: (progress: ImportProgress) => Effect.Effect<void>) => {
      // Progress is tracked in this process, not only streamed to the window that asked: the user may
      // leave the workspace while the import keeps running and come back to watch it finish.
      const report = (progress: ImportProgress) => {
        running.set(request.libraryID, progress)

        return onProgress ? onProgress(progress) : Effect.void
      }

      return Effect.gen(function* () {
        const stats = { scanned: 0, kept: 0, duplicates: 0, similar: 0, skipped: 0 }

        yield* report({ stage: "scan", current: "", processed: 0, total: 0, ...stats })

        const scanned = yield* scanFiles({ paths: request.paths }, {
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

        const selection = selectNewDocuments(scanned.documents, request.known)
        stats.duplicates = selection.duplicates.length
        stats.similar = selection.similar.length
        stats.kept = selection.kept.length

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

        // The identity is computed once here, from the same text that is about to be uploaded.
        const documents = selection.kept.map((document) => ({
          path: document.path,
          name: document.name,
          kind: document.kind,
          size: document.size,
          root: document.root,
          source: document.source,
          ...identify(document.content),
          text: document.content,
        }))

        yield* report({
          stage: "done",
          current: "",
          processed: scanned.documents.length,
          total: scanned.documents.length,
          ...stats,
        })

        return { documents, stats, discards }
      }).pipe(Effect.ensuring(Effect.sync(() => running.delete(request.libraryID))))
    },
    /** The import still running for a library, or null once it finished. */
    status: (libraryID: string) =>
      Effect.sync(() => {
        const progress = running.get(libraryID)

        return progress ? { ...progress, libraryID } : null
      }),
  }
}
