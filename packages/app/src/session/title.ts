import type { SessionInfo } from "@aicraft/client/promise"
import { displayLabel, isFallbackTitle } from "@aicraft/util/session-title-fallback"

const pattern = /^(New session|Child session) - \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

/** A row's label: the session's own title, or the translated name of a session the server left untitled. */
export function sessionLabel(
  session: Pick<SessionInfo, "title" | "parentID">,
  t: (key: "session.tab.session" | "session.tab.child") => string,
) {
  if (!isFallbackTitle(session.title)) return displayLabel(session)

  return t(session.parentID ? "session.tab.child" : "session.tab.session")
}

/** The stored title, unless it is the generated fallback that marks an untitled session. */
export function sessionTitle(title?: string) {
  if (!title) return undefined

  return title.match(pattern) ? undefined : title
}
