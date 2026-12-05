import type {
  KnowledgeDiscard,
  KnowledgeDocument,
  KnowledgeFileEntry,
  KnowledgeImportStats,
  KnowledgeFileExcerpt,
  Platform,
} from "@/runtime/platform/platform"
import type { KnowledgeFile } from "./store"

const EMPTY_STATS: KnowledgeImportStats = { scanned: 0, kept: 0, duplicates: 0, similar: 0, skipped: 0 }

/**
 * Opens the desktop picker, which accepts folders and files in one panel and several at a time.
 * The web build has no filesystem access, so it returns nothing and the UI explains why.
 */
export async function pickKnowledgeSources(platform: Platform) {
  const picked = await platform.pickKnowledgeSources?.()

  return picked?.paths ?? []
}

/**
 * Hands the chosen paths to the desktop main process. The kept documents' text comes back once and
 * goes straight to the server, which is the only place it is stored; content already present is
 * skipped. The folders are only read, never written to.
 */
export async function importKnowledge(input: {
  platform: Platform
  libraryID: string
  paths: ReadonlyArray<string>
}): Promise<
  | {
      files: KnowledgeFile[]
      documents: ReadonlyArray<KnowledgeDocument>
      stats: KnowledgeImportStats
      excerpts: ReadonlyArray<KnowledgeFileExcerpt>
      discards: ReadonlyArray<KnowledgeDiscard>
    }
  | undefined
> {
  if (input.platform.platform !== "desktop") return undefined

  const imported = await input.platform.importKnowledgePaths?.({
    libraryID: input.libraryID,
    paths: [...input.paths],
  })
  if (!imported) return undefined

  return {
    files: imported.files.map(toFile),
    documents: imported.documents,
    stats: imported.stats ?? EMPTY_STATS,
    excerpts: imported.excerpts,
    discards: imported.discards ?? [],
  }
}

function toFile(entry: KnowledgeFileEntry): KnowledgeFile {
  return {
    path: entry.path,
    name: entry.name,
    size: entry.size,
    kind: entry.kind,
    root: entry.root,
    source: entry.source,
  }
}
