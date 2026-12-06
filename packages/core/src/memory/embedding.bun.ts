export * as MemoryEmbedding from "./embedding.bun.js"

/**
 * The `@aicraft/memory` Embedder port over the shared bge client. The protocol, the recipe and
 * the managed llama-server lifecycle live in `@aicraft/bge`, so memory and knowledge cannot
 * drift apart. See `packages/bge/src/index.ts`.
 */
export {
  buildServerArgs,
  connectEmbedder,
  createEmbedder,
  createManagedEmbedder,
  createServerEmbedder,
  DIMENSIONS,
  ensureEmbedder,
  forgetEmbedder,
  MODEL,
  probeServer,
  QUERY_PREFIX,
  RECIPE,
  resolveEmbedding,
  resolveServerUrl,
  sharedEmbedder,
} from "@aicraft/bge"
export type { Embedder, FetchInit, FetchLike, ManagedOptions, ServerOptions } from "@aicraft/bge"
