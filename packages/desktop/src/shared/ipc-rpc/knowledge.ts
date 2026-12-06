import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

export const KnowledgeFileKind = Schema.Literals(["document", "spreadsheet", "text"])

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
  /** Folder the document was imported from; empty for a file imported on its own. */
  root: Schema.String,
  /** Absolute path of the original document, kept to show where it came from. */
  source: Schema.String,
  /** Whitespace-insensitive digest of the text, so a later import skips the same content. */
  hash: Schema.String,
  /** 64-bit SimHash as 16 hex characters, used to catch near-duplicates. */
  signature: Schema.String,
  /** Length of the normalised text, so short fingerprints are not treated as similar. */
  length: Schema.Number,
  text: Schema.String,
})

/**
 * The identity of a document the library already holds. The server owns the list, so the renderer
 * passes it in and the main process never keeps a copy of its own.
 */
export const KnownDocument = Schema.Struct({
  path: Schema.String,
  hash: Schema.String,
  signature: Schema.String,
  length: Schema.Number,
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
  payload: {
    libraryID: Schema.String,
    paths: Schema.Array(Schema.String),
    /** What the server already holds, so this process needs no index of its own. */
    known: Schema.Array(KnownDocument),
  },
  success: Schema.Struct({
    /** The kept documents' text, read once and uploaded; it is never stored on this machine. */
    documents: Schema.Array(KnowledgeDocument),
    stats: KnowledgeImportStats,
    discards: Schema.Array(KnowledgeDiscard),
  }),
})

/** The import still running for a library, so a UI that left and came back can rejoin it. */
export const KnowledgeImportStatus = Rpc.make("KnowledgeImportStatus", {
  payload: { libraryID: Schema.String },
  success: Schema.Struct({ progress: Schema.NullOr(KnowledgeImportProgress) }),
})

export const KnowledgeRpcs = RpcGroup.make(KnowledgePickSources, KnowledgeImportPaths, KnowledgeImportStatus)
