export * as KnowledgeEmbed from "./embed.js"

import { connectEmbedder } from "@aicraft/bge"
import type { Embedder } from "@aicraft/bge"

/**
 * The embedder the desktop main process uses: a shared client over the memory sidecar's resident
 * llama-server. Spawning stays with the sidecar; this file only connects. Absence degrades to the
 * lexical fallback — designed, not an error.
 */

/** Reachable now; undefined means the lexical fallback applies. */
export async function probe(): Promise<Embedder | undefined> {
  return connectEmbedder()
}
