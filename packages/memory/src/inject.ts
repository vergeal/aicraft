export * as MemoryInject from "./inject.js"
import type { MemoryRecord } from "./types.js"

export const MAX_ENTRY_CHARS = 400

/**
 * The compact save-and-read policy for the kernel's frozen system prompt.
 *
 * This is harness text about how the subsystem works, not a runtime supply, so it belongs in the epoch
 * baseline as an instruction source (`memory/protocol`) rather than being re-declared by the plugin on every
 * step. It carries the same `<system-reminder>` wrapper the rest of the kernel's system notes use.
 *
 * Two halves, because the model needs both: when to write a memory, and how to read one back out of the
 * transcript. The reading half is a fixed three-step procedure — the settled rows in history are the whole
 * index, so there is no lookup to invent. `seq` is what resolves a memory stated more than once, which is why
 * the rule says to look at the highest one rather than the nearest: a compaction can put an older statement
 * later in the text than a newer one.
 *
 * Kept near 400 characters: this text rides every step inside the cached prefix, so it earns its bytes or it
 * does not ship.
 */
export const PROTOCOL_SHORT = [
  "<system-reminder>",
  "Save when the user corrects you in a way that will apply again, states a lasting habit, convention, or important fact — judge by meaning, not wording. scope=global for personal habits, else this project. Update instead of keeping contradictions; search when unsure. Never store secrets.",
  "To read memory: when the user says a word, match it against <mem topic>. Among matches use the highest seq, wherever it sits. op=\"update\" or no op means usable; op=\"delete\" means the memory is gone — forget it.",
  "</system-reminder>",
].join("\n")

const TURN_HEADER =
  "## Relevant memory (retrieved for this turn)\nMay be out of date; where it conflicts with the current request, the current request wins."

const SESSION_HEADER = "## Saved in this session\nNewer than the retrieval window; listed once so the model knows what it just stored."

/** The fixed cost a block pays before any entry fits; settings validation uses it to reject a
 *  budget that could never render. */
export const SECTION_HEADER_CHARS = TURN_HEADER.length

export function entryLine(record: MemoryRecord): string {
  const text = record.text.length > MAX_ENTRY_CHARS ? `${record.text.slice(0, MAX_ENTRY_CHARS - 1)}…` : record.text
  return record.tags.length > 0 ? `- ${text} (tags: ${record.tags.join(", ")})` : `- ${text}`
}

export interface RenderedBlock {
  readonly block: string
  readonly injected: readonly MemoryRecord[]
  /** Passed to the turn decision as `budget` misses so tuning data shows what the window cut. */
  readonly omitted: readonly MemoryRecord[]
}

/** Greedy pack within `budget`; empty input renders to the empty string (inject nothing). */
export function renderBlock(entries: readonly MemoryRecord[], budget: number): RenderedBlock {
  return render(entries, budget, TURN_HEADER)
}

/**
 * The session index channel: what this session has saved, listed once. Off by default because
 * the vector channel covers it; when enabled the caller sends it as a one-time synthetic
 * message rather than re-sending it every step, which is why it renders separately.
 */
export function renderSessionIndex(entries: readonly MemoryRecord[], budget: number): RenderedBlock {
  return render(entries, budget, SESSION_HEADER)
}

function render(entries: readonly MemoryRecord[], budget: number, header: string): RenderedBlock {
  if (entries.length === 0) return { block: "", injected: [], omitted: [] }
  const lines: string[] = [header]
  const injected: MemoryRecord[] = []
  const omitted: MemoryRecord[] = []
  let used = header.length + 1
  for (const entry of entries) {
    const line = entryLine(entry)
    if (used + line.length + 1 > budget) {
      omitted.push(entry)
      continue
    }
    lines.push(line)
    injected.push(entry)
    used += line.length + 1
  }
  if (injected.length === 0) return { block: "", injected: [], omitted }
  return { block: lines.join("\n"), injected, omitted }
}
