import { Predicate } from "effect"
import type { NodePayload } from "./types"

export type ToolNode = Extract<NodePayload, { kind: "tool" }>["tool"]

/** One memory as a row can show it: the body stays markdown, the rest are the fields that say where it applies. */
export type MemoryItem = {
  readonly text: string
  readonly tags: readonly string[]
  readonly scope?: string
  /** The exact words that pull the memory in. */
  readonly triggers: readonly string[]
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

const strings = (value: unknown) => (Array.isArray(value) ? value.filter(Predicate.isString) : [])

const own = (value: unknown) => (Predicate.isString(value) && value.trim().length > 0 ? value : undefined)

/** A save states one trigger, a settled row states them as `topic`; both become the same list. */
const triggers = (fields: Record<string, unknown>) => {
  const single = own(fields.trigger)
  const listed = [...strings(fields.triggers), ...strings(fields.topic)]
  return single === undefined ? listed : [single, ...listed]
}

export const memoryItem = (value: unknown): MemoryItem | undefined => {
  const fields = record(value)

  if (!fields) return undefined
  const text = own(fields.text)

  if (text === undefined) return undefined

  return { text, tags: strings(fields.tags), scope: own(fields.scope), triggers: triggers(fields) }
}

/**
 * The memories a call wrote or read. A save carries them in its own input; a list or a search carries
 * them in the value Code Mode records beside the call, which is why a script's results no longer have
 * to be re-read out of one flattened text.
 */
export function memoryItems(tool: ToolNode): readonly MemoryItem[] {
  const input = record(tool.state.input)
  const metadata = "metadata" in tool.state ? record(tool.state.metadata) : undefined
  const output = record(metadata?.output)

  if (tool.name === "memory_save")
    return [input].flatMap((value) => {
      const saved = memoryItem(value)
      return saved === undefined ? [] : [saved]
    })

  if (tool.name === "memory_update") {
    const updated = memoryItem(output?.entry) ?? memoryItem(input)
    return updated === undefined ? [] : [updated]
  }

  if (tool.name === "memory_list" || tool.name === "memory_search")
    return Array.isArray(output?.entries) ? output.entries.flatMap((entry) => memoryItem(entry) ?? []) : []

  return []
}
