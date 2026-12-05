import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

export const KnowledgeFileKind = Schema.Literals(["document", "spreadsheet", "text"])

export const KnowledgeFileEntry = Schema.Struct({
  /** Path inside the library. Converted documents carry a `.md` name. */
  path: Schema.String,
  name: Schema.String,
  size: Schema.Number,
  kind: KnowledgeFileKind,
  /** Folder the document was imported from; empty for a file imported on its own. */
  root: Schema.String,
  /** Absolute path of the original document, kept to show where it came from. */
  source: Schema.String,
})

/** What one import looked at, kept and dropped. */
export const KnowledgeImportStats = Schema.Struct({
  scanned: Schema.Number,
  kept: Schema.Number,
  /** Files whose content already existed in the library. */
  duplicates: Schema.Number,
  /** Files whose content nearly matched an existing document. */
  similar: Schema.Number,
  /** Non-documents, empty files and documents whose text could not be read. */
  skipped: Schema.Number,
})

/** One document the import kept. Its text goes straight to the server, which is the only copy. */
export const KnowledgeDocument = Schema.Struct({
  path: Schema.String,
  name: Schema.String,
  kind: KnowledgeFileKind,
  size: Schema.Number,
  text: Schema.String,
})

/** Why one file was left out of a library. */
export const KnowledgeDiscardReason = Schema.Literals([
  "duplicate",
  "similar",
  "unsupported",
  "noise",
  "tooLarge",
  "empty",
])

/** One file an import left out, with enough detail to explain the decision. */
export const KnowledgeDiscard = Schema.Struct({
  reason: KnowledgeDiscardReason,
  /** Absolute path of the original file, or the library path for a duplicate. */
  path: Schema.String,
  name: Schema.String,
  /** Library path of the document this one duplicated or nearly matched. */
  matched: Schema.optional(Schema.String),
})

/** Opening text of one kept document, used to describe the library without reading every file. */
export const KnowledgeFileExcerpt = Schema.Struct({
  path: Schema.String,
  excerpt: Schema.String,
})

/** One step of an import, reported while it runs and kept until the library is reopened. */
export const KnowledgeImportProgress = Schema.Struct({
  libraryID: Schema.String,
  /** `scan` walks folders, `convert` reads documents, `dedupe` compares them, `done` ends the run. */
  stage: Schema.Literals(["scan", "convert", "dedupe", "done"]),
  /** Folder being walked, or the document being read. */
  current: Schema.String,
  processed: Schema.Number,
  /** Zero while a folder is still being walked. */
  total: Schema.Number,
  kept: Schema.Number,
  duplicates: Schema.Number,
  similar: Schema.Number,
  skipped: Schema.Number,
})

/** Opens one picker that accepts both files and folders, several at a time. */
export const KnowledgePickSources = Rpc.make("KnowledgePickSources", {
  success: Schema.Struct({ paths: Schema.Array(Schema.String) }),
})

/** Imports folders and files, keeping only knowledge documents the library does not already hold. */
export const KnowledgeImportPaths = Rpc.make("KnowledgeImportPaths", {
  payload: { libraryID: Schema.String, paths: Schema.Array(Schema.String) },
  success: Schema.Struct({
    files: Schema.Array(KnowledgeFileEntry),
    /** The kept documents' text, read once and uploaded; it is never stored on this machine. */
    documents: Schema.Array(KnowledgeDocument),
    stats: KnowledgeImportStats,
    excerpts: Schema.Array(KnowledgeFileExcerpt),
    discards: Schema.Array(KnowledgeDiscard),
  }),
})

/** Drops files from a library. The imported folder is never touched. */
export const KnowledgeDeleteFiles = Rpc.make("KnowledgeDeleteFiles", {
  payload: { libraryID: Schema.String, paths: Schema.Array(Schema.String) },
  success: Schema.Struct({}),
})

/** Records that the imported documents reached the server, so a failed upload can be retried. */
export const KnowledgeMarkSynced = Rpc.make("KnowledgeMarkSynced", {
  payload: { libraryID: Schema.String, paths: Schema.Array(Schema.String) },
  success: Schema.Struct({}),
})

/** Everything a library already holds, so a reopened workspace rebuilds its index from storage. */
export const KnowledgeListFiles = Rpc.make("KnowledgeListFiles", {
  payload: { libraryID: Schema.String },
  success: Schema.Struct({ files: Schema.Array(KnowledgeFileEntry) }),
})

/** The import still running for a library, so a UI that left and came back can rejoin it. */
export const KnowledgeImportStatus = Rpc.make("KnowledgeImportStatus", {
  payload: { libraryID: Schema.String },
  success: Schema.Struct({ progress: Schema.NullOr(KnowledgeImportProgress) }),
})

export const KnowledgeRpcs = RpcGroup.make(
  KnowledgePickSources,
  KnowledgeImportPaths,
  KnowledgeDeleteFiles,
  KnowledgeMarkSynced,
  KnowledgeListFiles,
  KnowledgeImportStatus,
)
