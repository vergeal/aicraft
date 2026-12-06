import { useQuery } from "@tanstack/solid-query"
import { createMemo } from "solid-js"
import type { ExperimentalServerKnowledgeSearchOutput } from "@aicraft/client/promise"
import { usePlatform } from "@/runtime/platform/platform"
import { useServer } from "@/runtime/server/current"
import { normalizeAgentList } from "@/runtime/server/global-sync/utils"
import type { Knowledge } from "../model"
import { linkKnowledgeLibrary } from "../link"
import type { KnowledgeLibrary } from "../store"

export type SearchHit = ExperimentalServerKnowledgeSearchOutput[number]

/**
 * The server owns indexing, retrieval and the documents themselves; the desktop app keeps only the
 * list of what a library holds. A library is readable by this project's Agents only after it is
 * assigned here.
 *
 * The knowledge page has no session, so the project it acts for is the last one this window used,
 * falling back to the first one the server lists.
 */
export function createWorkspaceData(knowledge: Knowledge) {
  const platform = usePlatform()
  const server = useServer()
  const ctx = server.ctx

  const project = () => ctx.projects.last() ?? ctx.projects.list()[0]
  const projectID = () => project()?.id
  const directory = () => project()?.worktree ?? ""
  const connected = () => server.ctx.sdk.connection.status() === "connected" && !!projectID()
  const sdk = () => server.ctx.sdk

  const agents = createMemo(() =>
    normalizeAgentList(ctx.data.location.agent.list({ directory: directory() }) ?? []).filter(
      (agent) => agent.mode !== "subagent" && !agent.hidden,
    ),
  )

  const assigned = useQuery(() => ({
    queryKey: [sdk().scope, "knowledge-workspace-assigned", projectID()],
    enabled: connected(),
    queryFn: () => sdk().api.experimental["server.knowledge"].assigned({ projectID: projectID()! }),
  }))

  const assignedRows = createMemo(() => assigned.data ?? [])
  const assignedIDs = createMemo(() => new Set(assignedRows().map((row) => row.id)))
  const infoOf = (libraryID: string) => assignedRows().find((row) => row.id === libraryID)
  const isLinked = (libraryID: string) => assignedIDs().has(libraryID)

  /** The server owns the documents, so the workspace rereads them instead of a cached local list. */
  const refreshLibrary = () => knowledge.libraries.refresh()

  const link = async (library: KnowledgeLibrary) => {
    if (!projectID() || !connected()) throw new Error("knowledge-workspace-unavailable")

    await linkKnowledgeLibrary({ api: sdk().api, library, projectID: projectID()! })
    await assigned.refetch()
  }

  const unlink = async (libraryID: string) => {
    if (!projectID()) throw new Error("knowledge-workspace-unavailable")

    await sdk().api.experimental["server.knowledge"].unassign({ projectID: projectID()!, libraryID })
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
    agents,
    projectID,
    connected,
    assigned,
    assignedRows,
    infoOf,
    isLinked,
    refreshLibrary,
    link,
    unlink,
    removeLibrary,
    removeDocuments,
    search,
    exportText,
    readDocument,
    reveal,
  }
}

export type WorkspaceData = ReturnType<typeof createWorkspaceData>
