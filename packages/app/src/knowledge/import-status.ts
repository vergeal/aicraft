/** @jsxImportSource react */
import { createStore, mutate, snapshot } from "@aicraft/ui/state"
import type { KnowledgeImportProgress } from "@/runtime/platform/platform"

/** One import the workspace is following; `summarize` is the description request after the files land. */
export type KnowledgeImportJob = Omit<KnowledgeImportProgress, "stage"> & {
  stage: KnowledgeImportProgress["stage"] | "summarize"
}

// Module scope on purpose: the desktop process keeps importing after the reader
// leaves the workspace, so the run outlives the component that started it.
const store = createStore<{
  jobs: Record<string, KnowledgeImportJob>
}>({
  jobs: {},
})

/**
 * Import progress lives outside the route: the desktop process keeps importing after the user leaves
 * the knowledge workspace, so coming back must show the run instead of an empty library.
 */
export const knowledgeImports = {
  get: (libraryID: string) => snapshot(store).jobs[libraryID],
  begin: (libraryID: string) =>
    mutate(store, (d) => {
      d.jobs[libraryID] = {
        libraryID,
        stage: "scan",
        current: "",
        processed: 0,
        total: 0,
        kept: 0,
        duplicates: 0,
        similar: 0,
        skipped: 0,
      }
    }),
  /** Progress from the desktop process, or the run it reports when the workspace reopens. */
  update: (progress: KnowledgeImportProgress) =>
    mutate(store, (d) => {
      d.jobs[progress.libraryID] = { ...progress }
    }),
  stage: (libraryID: string, stage: KnowledgeImportJob["stage"]) =>
    mutate(store, (d) => {
      const job = d.jobs[libraryID]
      if (job) job.stage = stage
    }),
  end: (libraryID: string) =>
    mutate(store, (d) => {
      delete d.jobs[libraryID]
    }),
}
