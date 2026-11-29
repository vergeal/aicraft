/** @jsxImportSource react */
import { abort } from "@aicraft/util/abort"
import { useEffect, useMemo, useRef, useState } from "react"
import { uniqueCommandPaletteEntries, type CommandPaletteEntry } from "./palette"
type SourceResult = {
  query: string
  items: CommandPaletteEntry[]
  failed: boolean
}
type SourceState = {
  abort?: AbortController
  seen: CommandPaletteEntry[]
}
const emptyResult: SourceResult = {
  query: "",
  items: [],
  failed: false,
}
export function matchesCommandPaletteEntry(entry: CommandPaletteEntry, query: string) {
  const value = query.trim().toLowerCase()
  if (!value) return true

  // The server matches sessions by title, so their "Session" group name must not match every one of them here.
  const category = entry.type === "session" ? undefined : entry.category
  return [entry.title, entry.description, category, entry.keywords, entry.path, entry.sessionID].some((text) =>
    text?.toLowerCase().includes(value),
  )
}
const typeOrder = {
  command: 0,
  session: 1,
  setting: 2,
  file: 3,
}

/** Search results: commands lead, then sessions (those open as tabs first, then the newest), settings and files. */
export function rankCommandPaletteEntries(
  entries: CommandPaletteEntry[],
  open: (entry: CommandPaletteEntry) => boolean,
) {
  return entries.toSorted(
    (a, b) =>
      typeOrder[a.type] - typeOrder[b.type] ||
      (a.type === "session" && b.type === "session"
        ? Number(open(b)) - Number(open(a)) || (b.updated ?? 0) - (a.updated ?? 0)
        : 0),
  )
}
export function createCommandPaletteSearch(props: {
  query: () => string
  items: (query: string) => CommandPaletteEntry[]
  sources: ((query: string, signal: AbortSignal) => Promise<CommandPaletteEntry[]>)[]
  /** Sessions open as tabs, which lead the matching sessions. */
  open?: (entry: CommandPaletteEntry) => boolean
}) {
  const query = props.query().trim()
  const local = props.items(query)

  // One entry per remote source, kept in a fixed-length array: the list of sources never
  // changes for a dialog, so the state array keeps its shape across renders.
  const states = useRef<SourceState[]>(props.sources.map(() => ({ seen: [] })))
  const [results, setResults] = useState<SourceResult[]>(() =>
    props.sources.map(() => ({ ...emptyResult })),
  )
  useEffect(() => {
    const controllers: AbortController[] = []
    props.sources.forEach((load, index) => {
      const state = states.current[index]!
      abort(state.abort)
      const current = new AbortController()
      state.abort = current
      controllers.push(current)
      void load(query, current.signal).then(
        (items) => {
          if (current.signal.aborted) return
          if (query && items.length > 0) state.seen = uniqueCommandPaletteEntries([...items, ...state.seen])
          setResults((previous) => {
            const next = [...previous]
            next[index] = { query, items, failed: false }
            return next
          })
        },
        () => {
          if (current.signal.aborted) return
          setResults((previous) => {
            const next = [...previous]
            next[index] = { query, items: [], failed: true }
            return next
          })
        },
      )
    })
    return () => controllers.forEach((controller) => controller.abort())
  }, [query, props.sources])

  const loading = false
  const items = useMemo(() => {
    const entries = uniqueCommandPaletteEntries([
      ...local,
      ...results.flatMap((result, index) => {
        if (result.query === query) return result.items
        if (!query) return []
        const seen = states.current[index]?.seen ?? []
        const matched = uniqueCommandPaletteEntries([...result.items, ...seen]).filter((item) =>
          matchesCommandPaletteEntry(item, query),
        )
        if (matched.length > 0) return matched
        return result.query && query.toLowerCase().startsWith(result.query.toLowerCase()) ? result.items : []
      }),
    ])
    if (!query) return entries
    return rankCommandPaletteEntries(entries, props.open ?? (() => false))
  }, [query, local, results])
  return {
    items,
    loading,
    failed: () => results.some((result) => result.query === query && result.failed),
  }
}
