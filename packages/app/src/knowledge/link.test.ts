import { expect, test } from "bun:test"
import type { ServerApi } from "@/runtime/server/api"
import type { KnowledgeLibrary } from "./store"
import { linkKnowledgeLibrary } from "./link"

const library: KnowledgeLibrary = {
  id: "library-1",
  name: "Handbook",
  summary: "",
  createdAt: 0,
  files: [
    {
      path: "handbook.md",
      name: "handbook.md",
      size: 18,
      kind: "text",
      root: "",
      source: "/tmp/handbook.md",
    },
  ],
  sources: [],
}

/** Records each server call in order, so a test can assert what ran and what did not. */
function fakeServer(calls: string[]) {
  const knowledge = {
    assign: async () => {
      calls.push("assign")

      return { projectID: "project-1", libraryID: library.id }
    },
  }

  // SAFETY: linkKnowledgeLibrary only reaches assign, implemented above.
  return { api: { experimental: { "server.knowledge": knowledge } } as unknown as ServerApi }
}

test("assigns a library the import already uploaded", async () => {
  const calls: string[] = []
  const { api } = fakeServer(calls)

  await linkKnowledgeLibrary({ api, library, projectID: "project-1" })

  expect(calls).toEqual(["assign"])
})
