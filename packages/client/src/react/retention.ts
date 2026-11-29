/** @jsxImportSource react */
import { useEffect } from "react"
import { Accessor } from "@aicraft/ui/react"
import type { Data } from "./data"
export function createSessionRetention(input: {
  session: Pick<Data["session"], "list" | "root" | "evict"> & {
    message?: Pick<Data["session"]["message"], "list">
  }
  current: Accessor<string | undefined>
  keep: Accessor<readonly string[]>
  limit: number
}) {
  let previous: string | undefined
  let recent: string[] = []
  let evicted = new Map<string, string>()
  useEffect(() => {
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
    const count = (id: string) => (() => input.session.message?.list(id).length ?? 0)()
    const excluded = new Map(
      input.session.list().flatMap((session) => {
        const root = input.session.root(session.id)
        return retained.has(root) ? [] : [[session.id, root] as const]
      }),
    )
    // New descendants and non-retained sessions repopulated by background turns need eviction even when their root was already evicted.
    const roots = new Set(
      [...excluded].filter(([id, root]: readonly [string, string]) => evicted.get(id) !== `${root}:${count(id)}`).map(([, root]: readonly [string, string]) => root),
    )
    ;(() => roots.forEach((root) => input.session.evict(root)))()
    evicted = new Map([...excluded].map(([id, root]: readonly [string, string]) => [id, `${root}:${count(id)}`]))
  }, [])
}
