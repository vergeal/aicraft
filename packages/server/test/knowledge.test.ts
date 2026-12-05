import path from "node:path"
import { expect } from "bun:test"
import { Aicraft } from "@aicraft/client"
import { Effect } from "effect"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const client = (handler: (request: Request) => Promise<Response>) =>
  Aicraft.make({
    baseUrl: "http://aicraft.local",
    fetch: Object.assign((input: string | URL | Request, init?: RequestInit) => handler(new Request(input, init)), {
      preconnect: fetch.preconnect,
    }),
  })

it.live("rejects assigning a library the server has no copy of and lists a synced library once assigned", () =>
  Effect.gen(function* () {
    const dir = (yield* tmpdirScoped("aicraft-knowledge-api-")).path
    const handler = yield* ServerFetch.make({
      app: { version: "test" },
      database: { path: path.join(dir, "aicraft.db") },
      config: { directory: dir, project: true, claude: false },
      models: { fetch: false },
      fs: { filewatcher: false },
    })
    const api = client(handler)
    const route = (method: string, path: string) =>
      handler(new Request(`http://aicraft.local${path}`, { method }))

    yield* Effect.promise(async () => {
      // A Session creates the Project that knowledge assignments hang off.
      const session = await api.session.create({ location: { directory: dir } })
      const projectID = session.projectID

      // project_knowledge's foreign key rejects a library the server has no copy of, which must read as a bad request.
      const missing = await route("PUT", `/api/experimental/knowledge/assigned/${projectID}/missing-library`)
      expect(missing.status).toBe(400)
      expect(await missing.json()).toMatchObject({
        _tag: "InvalidRequestError",
        kind: "knowledge",
        message: "Knowledge library not found: missing-library",
      })
      const unassigned = await route("DELETE", `/api/experimental/knowledge/assigned/${projectID}/missing-library`)
      expect(unassigned.status).toBe(400)

      // A library synced first has a server copy, so assigning it succeeds and the Project lists it.
      await api.experimental["server.knowledge"].sync({
        libraryID: "synced-library",
        name: "Synced",
        documents: [{ path: "guide.md", name: "guide", kind: "document", size: 11, text: "hello world" }],
      })
      const assigned = await route("PUT", `/api/experimental/knowledge/assigned/${projectID}/synced-library`)
      expect(assigned.status).toBe(204)
      expect(await api.experimental["server.knowledge"].assigned({ projectID })).toMatchObject([
        { id: "synced-library" },
      ])
    })
  }).pipe(Effect.scoped),
)

it.live("keeps document text on the server, merges a re-upload, and drops removed documents", () =>
  Effect.gen(function* () {
    const dir = (yield* tmpdirScoped("aicraft-knowledge-documents-")).path
    const handler = yield* ServerFetch.make({
      app: { version: "test" },
      database: { path: path.join(dir, "aicraft.db") },
      config: { directory: dir, project: true, claude: false },
      models: { fetch: false },
      fs: { filewatcher: false },
    })
    const api = client(handler)
    const knowledge = api.experimental["server.knowledge"]

    yield* Effect.promise(async () => {
      const document = (path: string) => knowledge.document({ libraryID: "library-1", path })

      await knowledge.sync({
        libraryID: "library-1",
        name: "Handbook",
        documents: [
          { path: "a.md", name: "a", kind: "document", size: 5, text: "alpha" },
          { path: "b.md", name: "b", kind: "document", size: 4, text: "beta" },
        ],
      })

      // The server is the only place the text lives, so a preview reads it back from here.
      expect(await document("a.md")).toEqual({ text: "alpha" })

      // A re-upload of one changed document merges: the untouched one keeps its text and slices.
      await knowledge.sync({
        libraryID: "library-1",
        name: "Handbook",
        documents: [{ path: "b.md", name: "b", kind: "document", size: 5, text: "beta2" }],
      })
      expect(await document("a.md")).toEqual({ text: "alpha" })
      expect(await document("b.md")).toEqual({ text: "beta2" })

      await knowledge.documents({ libraryID: "library-1", paths: ["a.md"] })
      expect(await document("a.md")).toEqual({ text: "" })
      expect((await knowledge.list())[0]).toMatchObject({ id: "library-1", documentCount: 1 })

      // Reindexing is the server's own job now that it owns the text.
      await knowledge.index({ libraryID: "library-1" })
    })
  }).pipe(Effect.scoped),
)
