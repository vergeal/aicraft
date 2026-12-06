import { useQuery } from "@tanstack/solid-query"
import { createMemo } from "solid-js"
import type { ExperimentalServerKnowledgeSearchOutput } from "@aicraft/client/promise"
import { usePlatform } from "@/runtime/platform/platform"
import { useServer } from "@/runtime/server/current"
import type { Knowledge } from "../model"
import { linkKnowledgeLibrary } from "../link"
import type { KnowledgeLibrary } from "../store"
import type { WorkspaceState } from "./state"

export type SearchHit = ExperimentalServerKnowledgeSearchOutput[number]

/**
 * The server owns indexing, retrieval and the documents themselves; the desktop app keeps only the
 * list of what a library holds. A library is searchable by a project only after it is granted to
 * that project.
 *
 * The grant page acts for one explicitly selected project, so a library is never assigned to a
 * project the user did not pick. Before a project is chosen the last one this window used stands in.
 */
export function createWorkspaceData(knowledge: Knowledge, ui: WorkspaceState) {
  const platform = usePlatform()
  const server = useServer()
  const ctx = server.ctx

  const projects = () => ctx.projects.list()
  const project = () =>
    projects().find((entry) => entry.id === ui.store.accessProjectID) ?? ctx.projects.last() ?? projects()[0]
  const projectID = () => project()?.id
  const connected = () => server.ctx.sdk.connection.status() === "connected" && !!projectID()
  const sdk = () => server.ctx.sdk

  const assigned = useQuery(() => ({
    queryKey: [sdk().scope, "knowledge-workspace-assigned", projectID()],
    enabled: connected(),
    queryFn: () => sdk().api.experimental["server.knowledge"].assigned({ projectID: projectID()! }),
  }))

  const assignedIDs = createMemo(() => new Set((assigned.data ?? []).map((row) => row.id)))
  const isAssigned = (libraryID: string) => assignedIDs().has(libraryID)

  /** The server owns the documents, so the workspace rereads them instead of a cached local list. */
  const refreshLibrary = () => knowledge.libraries.refresh()

  /** Grants one library to one project. The selected project is always the one the page shows. */
  const assign = async (library: KnowledgeLibrary, targetProjectID: string) => {
    if (!connected()) throw new Error("knowledge-workspace-unavailable")

    await linkKnowledgeLibrary({ api: sdk().api, library, projectID: targetProjectID })
    await assigned.refetch()
  }

  const unassign = async (libraryID: string, targetProjectID: string) => {
    if (!connected()) throw new Error("knowledge-workspace-unavailable")

    await sdk().api.experimental["server.knowledge"].unassign({ projectID: targetProjectID, libraryID })
    await assigned.refetch()
  }

  /** The server owns the library, so deleting it here deletes the only copy. */
  const removeLibrary = async (libraryID: string) => {
    await sdk().api.experimental["server.knowledge"].remove({ libraryID })
  }

  const removeDocuments = async (libraryID: string, paths: ReadonlyArray<string>) => {
    await sdk().api.experimental["server.knowledge"].documents({ libraryID, paths: [...paths] })
  }

  const search = async (query: string) => {
    if (!query.trim()) return []

    return sdk().api.experimental["server.knowledge"].search({
      query,
      projectID: projectID(),
      limit: 30,
    })
  }

  /** Reads one document from the server, which holds the only copy of its text. */
  const readDocument = async (libraryID: string, path: string) => {
    const result = await sdk()
      .api.experimental["server.knowledge"].document({ libraryID, path })
      .catch(() => undefined)

    return result?.text ?? ""
  }

  const exportText = async (libraryID: string, path: string, name: string) => {
    const save = platform.saveFile

    if (!save) return false
    const text = await readDocument(libraryID, path)

    return save({ defaultPath: name.endsWith(".md") ? name : `${name}.md` }, text)
  }

  const reveal = async (path: string, source: string) => {
    const revealPath = platform.revealPath

    if (!revealPath) return false

    return revealPath(source || path)
  }

  return {
    projects,
    project,
    connected,
    isAssigned,
    refreshLibrary,
    assign,
    unassign,
    removeLibrary,
    removeDocuments,
    search,
    exportText,
    readDocument,
    reveal,
  }
}

export type WorkspaceData = ReturnType<typeof createWorkspaceData>
