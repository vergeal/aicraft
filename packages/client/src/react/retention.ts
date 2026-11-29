/**
 * Session retention: which conversations keep their messages in memory.
 *
 * This is a pure policy object, not a hook. It is consumed by the data layer
 * (from `@aicraft/client`, which must not depend on React) and by the app's
 * server runtime, so the caller decides when to run it:
 *
 * - the app runs `apply` from an effect whose dependencies are the viewed
 *   session and the kept set;
 * - a test calls it directly.
 *
 * Solid tracked those two reads through `createEffect`; React has no ambient
 * tracking, so they are plain functions the caller passes in.
 */
import type { Data } from "./data"

export interface SessionRetentionInput {
  session: Pick<Data["session"], "list" | "root" | "evict"> & {
    message?: Pick<Data["session"]["message"], "list">
  }
  /** The session the reader is looking at, if any. */
  current: () => string | undefined
  /** Sessions pinned for another reason, such as an open panel. */
  keep: () => readonly string[]
  limit: number
}

export function createSessionRetention(input: SessionRetentionInput) {
  let previous: string | undefined
  let recent: string[] = []
  let evicted = new Map<string, string>()

  return {
    /**
     * Recomputes recency and evicts the sessions that fell out of it.
     *
     * Idempotent: calling it with the same viewed session evicts nothing new,
     * which is what makes it safe to run from an effect on every dependency
     * change.
     */
    apply() {
      const viewed = input.current()
      const current = viewed === undefined ? undefined : input.session.root(viewed)
      const keep = new Set(input.keep().map((id) => input.session.root(id)))

      // Resolve again when metadata arrives, but only navigation advances recency.
      recent = [
        ...new Set([
          ...(viewed !== previous && current !== undefined ? [current] : []),
          ...recent.map((id) => input.session.root(id)),
        ]),
      ]
      previous = viewed

      const retained = new Set([...keep, ...recent.filter((id) => !keep.has(id)).slice(0, input.limit)])
      if (current !== undefined) retained.add(current)
      recent = recent.filter((id) => retained.has(id))

      const count = (id: string) => input.session.message?.list(id).length ?? 0
      const excluded = new Map(
        input.session.list().flatMap((session) => {
          const root = input.session.root(session.id)
          return retained.has(root) ? [] : [[session.id, root] as const]
        }),
      )

      // A descendant repopulated by a background turn is evicted even when its
      // root was already evicted, so the stamp carries the message count.
      const roots = new Set(
        [...excluded].filter(([id, root]) => evicted.get(id) !== `${root}:${count(id)}`).map(([, root]) => root),
      )
      roots.forEach((root) => input.session.evict(root))
      evicted = new Map([...excluded].map(([id, root]) => [id, `${root}:${count(id)}`]))
    },
  }
}
