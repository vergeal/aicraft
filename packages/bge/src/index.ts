export * as BGE from "./index.js"

import { spawn } from "node:child_process"
import { DIMENSIONS, MODEL, QUERY_PREFIX, RECIPE } from "./recipe.js"

/**
 * The one bge/llama.cpp client: protocol constants, the `/v1/embeddings` client over
 * llama-server's embedding mode (`--embedding --pooling cls`), and the resolution order
 * every consumer shares (an `AICRAFT_EMBEDDING_URL` server, then the app-managed
 * `AICRAFT_LLAMA_SERVER` + `AICRAFT_EMBED_MODEL` pair, then absent — a designed fallback,
 * not an error). Memory stamps these constants into stored vectors; knowledge embeds its
 * chunks with the same recipe, so scores stay comparable across consumers.
 *
 * Two callers exist:
 * - the owner of the runtime calls `createEmbedder()`, which spawns the managed server when
 *   the environment asks for it;
 * - every other consumer calls `connectEmbedder()`, which only connects to a running server
 *   and never spawns a second one.
 *
 * `Embedder` mirrors the port in `@aicraft/memory`; structural typing keeps the two
 * compatible without this low-level package depending on the memory subsystem.
 */

export { DIMENSIONS, MODEL, QUERY_PREFIX, RECIPE } from "./recipe.js"

/** The memory subsystem's embedding port. See `packages/memory/src/types.ts`. */
export interface Embedder {
  readonly dimensions: number
  /** Identifies the model + prefix recipe. Changing it invalidates every stored vector, which
   *  is why it is stamped on the row rather than trusted from the adapter. */
  readonly version: string
  readonly embed: (text: string) => Promise<readonly number[]>
  /** The write path embeds in batches; a missing batch stays unscored rather than failing the save. */
  readonly embedAll: (texts: readonly string[]) => Promise<readonly (readonly number[])[]>
}

const BATCH = 16

const TIMEOUT_MS = 30_000

const PROBE_TIMEOUT_MS = 1_200

export interface ServerOptions {
  readonly baseUrl: string
  readonly dimensions?: number
  readonly timeoutMs?: number
  /** Sent as `model` in the request body; llama-server only logs it. */
  readonly model?: string
}

export interface FetchInit {
  readonly method: string
  readonly headers: Record<string, string>
  readonly body: string
}

export type FetchLike = (
  url: string,
  init: FetchInit,
) => Promise<{ status: number; text: () => Promise<string>; json: () => Promise<unknown> }>

export interface ManagedOptions {
  readonly binary: string
  readonly model: string
  readonly port: number
  readonly readyTimeoutMs?: number
}

/** One array per input, in order; a mismatch means the server batched differently than we asked,
 *  which would silently misalign stored vectors against their rows. */
function parseVectors(rows: unknown, expected: number, dimensions: number): readonly number[][] {
  if (!Array.isArray(rows) || rows.length !== expected)
    throw new Error(`embedding server returned ${Array.isArray(rows) ? rows.length : "??"} vectors for ${expected} texts`)
  return rows.map((row, index) => {
    const vector = (row as { embedding?: unknown }).embedding

    if (!Array.isArray(vector) || vector.length !== dimensions || vector.some((value) => typeof value !== "number"))
      throw new Error(`embedding server vector ${index} is not ${dimensions} numbers`)
    return vector as number[]
  })
}

/** The client over a running llama-server. Batches internally; keeps a warm server fast. */
export function createServerEmbedder(options: ServerOptions, fetchImpl?: FetchLike): Embedder {
  const dimensions = options.dimensions ?? DIMENSIONS
  const timeout = options.timeoutMs ?? TIMEOUT_MS
  const fetch: FetchLike =
    fetchImpl ??
    ((url, init) => globalThis.fetch(url, { ...init, signal: AbortSignal.timeout(timeout) }))
  const embedBatch = async (texts: readonly string[]): Promise<readonly number[][]> => {
    const out: number[][] = []
    for (let start = 0; start < texts.length; start += BATCH) {
      const response = await fetch(`${options.baseUrl}/v1/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input: texts.slice(start, start + BATCH), model: options.model ?? MODEL }),
      })
      if (response.status < 200 || response.status >= 300)
        throw new Error(`embedding server ${options.baseUrl} responded ${response.status}: ${(await response.text()).slice(0, 200)}`)
      const body = (await response.json()) as { data?: unknown }
      out.push(...parseVectors(body.data, Math.min(BATCH, texts.length - start), dimensions))
    }
    return out
  }
  return {
    dimensions,
    version: RECIPE,
    embed: async (text) => (await embedBatch([QUERY_PREFIX + text]))[0] ?? [],
    embedAll: async (texts) => embedBatch(texts),
  }
}

/** llama.cpp's embedding-mode argv; the memory sidecar spawns with exactly this. */
export function buildServerArgs(options: ManagedOptions): string[] {
  return [
    options.binary,
    "-m",
    options.model,
    "--embedding",
    "--pooling",
    "cls",
    "--embd-normalize",
    "2",
    "--port",
    String(options.port),
    "--log-disable",
  ]
}

export async function createManagedEmbedder(options: ManagedOptions): Promise<{ embedder: Embedder; stop: () => void }> {
  const args = buildServerArgs(options)
  const child = spawn(args[0], args.slice(1), { stdio: "ignore" })
  const deadline = Date.now() + (options.readyTimeoutMs ?? 20_000)
  const baseUrl = `http://127.0.0.1:${options.port}`
  while (true) {
    try {
      const probe = await fetch(`${baseUrl}/v1/models`)
      if (probe.ok) break
    } catch {}
    if (Date.now() > deadline) {
      child.kill()
      throw new Error(`llama-server did not become ready on port ${options.port}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return { embedder: createServerEmbedder({ baseUrl, dimensions: DIMENSIONS }), stop: () => child.kill() }
}

/**
 * Resolution order: an already-running server (`AICRAFT_EMBEDDING_URL`, development and the
 * spike), then the app-managed pair (`AICRAFT_LLAMA_SERVER` + `AICRAFT_EMBED_MODEL`, later the
 * installer-owned paths). Undefined means the vector channel is absent and consumers degrade
 * to their lexical path — the designed fallback, not an error.
 */
export function resolveEmbedding(): { baseUrl: string } | ManagedOptions | undefined {
  const url = process.env.AICRAFT_EMBEDDING_URL

  if (url !== undefined && url !== "") return { baseUrl: url }
  const binary = process.env.AICRAFT_LLAMA_SERVER
  const model = process.env.AICRAFT_EMBED_MODEL

  if (binary !== undefined && model !== undefined)
    return { binary, model, port: Number(process.env.AICRAFT_EMBED_PORT ?? 18081) }
  return undefined
}

/**
 * Where a running server would listen: the explicit URL wins, otherwise the shared port the
 * managed runtime binds. Always defined, so a consumer probes before trusting it.
 */
export function resolveServerUrl(): string {
  const url = process.env.AICRAFT_EMBEDDING_URL

  if (url !== undefined && url !== "") return url.replace(/\/+$/, "")
  return `http://127.0.0.1:${Number(process.env.AICRAFT_EMBED_PORT ?? 18081)}`
}

/** Reachable now; undefined means the lexical fallback applies. */
export async function probeServer(baseUrl: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<string | undefined> {
  try {
    const response = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(timeoutMs) })
    return response.ok ? baseUrl : undefined
  } catch {
    return undefined
  }
}

/**
 * Connect a consumer that does not own the runtime (knowledge retrieval): probe the shared
 * server and return a client, or undefined to stay lexical. Never spawns a second server.
 */
export async function connectEmbedder(timeoutMs?: number): Promise<Embedder | undefined> {
  const host = await probeServer(resolveServerUrl(), timeoutMs)
  return host ? createServerEmbedder({ baseUrl: host }) : undefined
}

/** Best-effort bridge between the two resolution shapes; undefined stays undefined. */
export async function createEmbedder(): Promise<{ embedder: Embedder; stop: () => void } | undefined> {
  const target = resolveEmbedding()

  if (target === undefined) return undefined
  if ("baseUrl" in target) return { embedder: createServerEmbedder(target), stop: () => {} }
  return createManagedEmbedder(target)
}
