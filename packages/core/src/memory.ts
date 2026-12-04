export * as Memory from "./memory.js"

import { Memory as MemorySchema } from "@aicraft/schema/memory"

/** The canonical wire contract, re-exported so the plugin host and the settings RPC share one schema identity. */
export const Entry = MemorySchema.Entry
export type Entry = MemorySchema.Entry
export const Scope = MemorySchema.Scope
export type Scope = MemorySchema.Scope

/** The kv scan ceiling the one-time migration still honors. Memory itself has no kv store: SQL is
 *  the only owner, and `migrateKv` deletes each source row as it moves it. */
export const MAX_SCAN = 2_000
