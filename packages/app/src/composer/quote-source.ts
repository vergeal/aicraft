/** @jsxImportSource react */
import { createStore } from "@aicraft/ui/state"
import type { ComposerStore, TimelineQuoteSource } from "./schema"

/** App-only source coordinates, persisted with drafts but never included in requests. */
export type QuoteSource = TimelineQuoteSource

/**
 * The quote sources of one composer, plus the quote whose open comment editor keeps its source highlighted.
 *
 * Callers read `state` outside render (submit effects, the highlight pass), so it exposes the current values through
 * getters rather than holding a copy that would go stale between writes.
 */
export function createComposerQuoteSource(draft?: {
  get: () => ComposerStore["quoteSources"]
  set: (key: string, source: QuoteSource | undefined) => void
}) {
  const sources = createStore<Record<string, QuoteSource | undefined>>({})
  const pending = createStore<{ key: string | undefined }>({ key: undefined })
  const state = {
    get sources() {
      return draft?.get() ?? sources.getState()
    },
    get pending() {
      return pending.getState().key
    },
  }
  const setSource = (key: string, source: QuoteSource | undefined) => {
    if (draft) return draft.set(key, source)
    sources.setState({ [key]: source })
  }
  return {
    state,
    add: (key: string, source: QuoteSource) => setSource(key, source),
    pend: (key: string) => pending.setState({ key }),
    settle: () => pending.setState({ key: undefined }),
    retain: (keys: string[]) => {
      Object.keys(state.sources).forEach((key) => {
        if (!keys.includes(key)) setSource(key, undefined)
      })
      const current = state.pending
      if (current && !keys.includes(current)) pending.setState({ key: undefined })
    },
  }
}
