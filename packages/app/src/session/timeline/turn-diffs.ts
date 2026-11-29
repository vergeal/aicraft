/** @jsxImportSource react */
import { createStore } from "@aicraft/ui/state"
import type { FileDiffInfo } from "@aicraft/client/promise"
import type { TurnDiffInput } from "@aicraft/session-ui/context"

/**
 * One tab's in-memory cache of the files each finished turn changed. A finished turn's snapshots never
 * change, so each turn loads once per tab and survives the timeline remounting; closing the tab drops it.
 */
export function createTurnDiffCache() {
  const diffs = createStore<Record<string, readonly FileDiffInfo[] | undefined>>({})
  const loading = new Set<string>()
  const key = (input: TurnDiffInput) => `${input.sessionID}/${input.from}`
  return {
    get: (input: TurnDiffInput) => diffs.getState()[key(input)],
    load(input: TurnDiffInput, fetch: () => Promise<readonly FileDiffInfo[]>) {
      const id = key(input)
      if (diffs.getState()[id] || loading.has(id)) return
      loading.add(id)
      // A failed load leaves the turn unloaded, so the next request retries.
      void fetch()
        .then(
          (value) => diffs.setState({ [id]: value }),
          () => undefined,
        )
        .finally(() => loading.delete(id))
    },
  }
}
