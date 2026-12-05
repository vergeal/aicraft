import type { KnowledgeDocument } from "@/runtime/platform/platform"
import type { ServerApi } from "@/runtime/server/api"
import type { KnowledgeLibrary } from "./store"

/**
 * The server keeps the only copy of a library's text, so an import uploads the documents it read.
 * The call merges by content hash: unchanged documents keep their index and the rest are rebuilt.
 */
export async function syncKnowledgeLibrary(input: {
  api: ServerApi
  library: Pick<KnowledgeLibrary, "id" | "name"> & { description?: string }
  documents: ReadonlyArray<KnowledgeDocument>
  onProgress?: (progress: { read: number; total: number; current: string }) => void
}) {
  const total = input.documents.length
  input.onProgress?.({ read: 0, total, current: "" })

  const result = await input.api.experimental["server.knowledge"].sync({
    libraryID: input.library.id,
    name: input.library.name,
    description: input.library.description,
    documents: [...input.documents],
  })

  input.onProgress?.({ read: total, total, current: "" })

  return result
}

export async function removeKnowledgeDocuments(api: ServerApi, libraryID: string, paths: ReadonlyArray<string>) {
  await api.experimental["server.knowledge"].documents({ libraryID, paths: [...paths] })
}

export async function removeKnowledgeLibraryFromServer(api: ServerApi, libraryID: string) {
  await api.experimental["server.knowledge"].remove({ libraryID })
}
