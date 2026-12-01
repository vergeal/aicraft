import { ServerConnection } from "@/runtime/server/registry"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import type { LocalProject } from "@/shell/state/layout"

/** The container key of the recent list; a project's sessions number inside their own container. */
export const RECENT_GROUP = "replica-sidebar-recent"

/** Project folders sort in their own container, so a session index never mixes with a folder index. */
export const PROJECT_GROUP = "replica-sidebar-projects"

/**
 * Sessions opened in this window. `time.viewed` cannot answer "has this been opened": the server records a view only
 * once the session has a completed execution newer than the last viewed one, so a freshly created session stays
 * unviewed after it is opened. Clearing on reload is harmless because the creation chip only plays on the event.
 */
export const openedSessions = new Set<string>()

/**
 * One project folder in the workspace tree: the sessions that sit under it, plus the server and directory its
 * actions run against. A session row reads both from its own entry; a folder spans entries, so they are settled
 * when the folder is built.
 */
export type ReplicaProjectGroup = {
  key: string
  name: string
  entries: InboxEntry[]
  /** Whether any session in the folder is pinned, which is why an emptied folder leaves the tree. */
  pinned: boolean
  server: ServerConnection.Key
  conn: ServerConnection.Any
  directory: string
  /** The project record a rename writes to. A session whose project has not synced yet has none. */
  project: LocalProject | undefined
}
