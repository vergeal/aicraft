/** @jsxImportSource react */
import { usePlatform } from "@/runtime/platform/platform"
import { ServerConnection } from "@/runtime/server/registry"
import { authTokenFromCredentials } from "./api"
import {
  createServerHealthState,
  selectServerHealthRecord,
  transitionServerHealth,
  type ServerHealth,
  type ServerHealthEvent,
  type ServerHealthInput,
  type ServerProbe,
  type ServerProbeResult,
} from "./health-machine"
import { endpointCredentials } from "./machine"
import { ClientError, isUnauthorizedError, Aicraft } from "@aicraft/client"
import { useEffect, useRef, useState } from "react"
import { Accessor } from "@aicraft/ui/react"
import { createStore, mutate, type Store } from "@aicraft/ui/state"
import { useStore } from "@aicraft/ui/state/react"
import { liveStore } from "@/runtime/persistence/live-store"
interface CheckServerHealthOptions {
  timeoutMs?: number
  signal?: AbortSignal
  retryCount?: number
  retryDelayMs?: number
}
const defaultTimeoutMs = 30_000
const defaultRetryCount = 2
const defaultRetryDelayMs = 100
const cacheMs = 750

// `at` is when the probe started, then when it answered: a probe that hangs is shared only briefly.
const healthCache = new Map<
  string,
  {
    at: number
    fetch: typeof globalThis.fetch
    promise: Promise<ServerProbeResult>
  }
>()

/** A signal that aborts after a timeout, and how to stop its timer early when one runs. */
type Timeout = {
  readonly signal: AbortSignal
  readonly clear?: () => void
}
function timeoutSignal(timeoutMs: number): Timeout {
  // Some runtimes lack `AbortSignal.timeout` or throw from it; a timer stands in.
  if ("timeout" in AbortSignal) {
    try {
      return {
        signal: AbortSignal.timeout(timeoutMs),
      }
    } catch {}
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  }
}
function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException("Aborted", "AbortError"))
    }
    signal?.addEventListener("abort", onAbort, {
      once: true,
    })
  })
}

// SAFETY: a rejection's reason is unknown by contract; this is the boundary that classifies it, by `instanceof` only.
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- see SAFETY above
function retryable(error: unknown, signal?: AbortSignal) {
  if (signal?.aborted) return false
  if (error instanceof ClientError) return error.reason === "Transport"
  if (!(error instanceof Error)) return false
  if (error.name === "AbortError" || error.name === "TimeoutError") return false
  if (error instanceof TypeError) return true
  return /network|fetch|econnreset|econnrefused|enotfound|timedout/i.test(error.message)
}
const unreachable = {
  type: "unreachable",
} as const
export async function checkServerHealth(
  server: ServerConnection.HttpBase,
  fetch: typeof globalThis.fetch,
  opts?: CheckServerHealthOptions,
): Promise<ServerProbeResult> {
  const timeout = opts?.signal ? undefined : timeoutSignal(opts?.timeoutMs ?? defaultTimeoutMs)
  const signal = opts?.signal ?? timeout?.signal
  const retryCount = opts?.retryCount ?? defaultRetryCount
  const retryDelayMs = opts?.retryDelayMs ?? defaultRetryDelayMs
  const headers = server.password
    ? {
        Authorization: `Basic ${authTokenFromCredentials({
          password: server.password,
        })}`,
      }
    : undefined
  const next = (count: number, retry: boolean): Promise<ServerProbeResult> => {
    if (count >= retryCount || !retry) return Promise.resolve(unreachable)
    return wait(retryDelayMs * (count + 1), signal)
      .then(() => attempt(count + 1))
      .catch(() => unreachable)
  }
  const attempt = async (count: number): Promise<ServerProbeResult> => {
    const current = await Aicraft.make({
      baseUrl: server.url,
      fetch,
      headers,
    })
      .server.info({
        signal,
      })
      .then((status) => ({
        data: {
          type: "healthy" as const,
          version: status.version,
          hostname: status.hostname,
        },
      }))
      .catch((error) => ({
        error,
      }))
    if ("data" in current) return current.data
    if (signal?.aborted) return unreachable
    if (isUnauthorizedError(current.error))
      return {
        type: "unauthorized",
      }
    return next(count, retryable(current.error, signal))
  }
  return attempt(0).finally(() => timeout?.clear?.())
}
export function useCheckServerHealth() {
  const platform = usePlatform()
  const fetcher = platform.fetch ?? globalThis.fetch
  return (http: ServerConnection.HttpBase) => {
    const key = endpointCredentials(http)
    const hit = healthCache.get(key)
    const now = Date.now()
    if (hit && hit.fetch === fetcher && now - hit.at < cacheMs) return hit.promise
    const promise = checkServerHealth(http, fetcher).finally(() => {
      if (healthCache.get(key)?.promise === promise)
        healthCache.set(key, {
          at: Date.now(),
          fetch: fetcher,
          promise,
        })
    })
    healthCache.set(key, {
      at: now,
      fetch: fetcher,
      promise,
    })
    return promise
  }
}
export const useServerHealth = (servers: Accessor<ServerConnection.Any[]>, onProbe?: (probe: ServerProbe) => void) => {
  return createServerHealth(servers, useCheckServerHealth(), onProbe)
}
export function createServerHealth(
  servers: Accessor<ServerConnection.Any[]>,
  check: (http: ServerConnection.HttpBase) => Promise<ServerProbeResult>,
  onProbe?: (probe: ServerProbe) => void,
) {
  const [machine, setMachine] = useState(() => createServerHealthState())
  // A probe answers after the render that started it, so the callback must read the machine as it is now: the render's
  // `machine` is a snapshot taken before this very event. `dispatch` writes both, so the ref never goes backwards.
  const current = useRef(machine)
  // The status store outlives a render: it is the read side of the machine, and a provider that re-renders would
  // otherwise publish an empty one and lose every server's health.
  const statusStore = useRef<Store<Record<ServerConnection.Key, ServerHealth | undefined>> | undefined>(undefined)
  if (!statusStore.current) statusStore.current = createStore<Record<ServerConnection.Key, ServerHealth | undefined>>({})
  const status = liveStore(statusStore.current)
  const store = statusStore.current
  // Readers reach the status as `global.servers.health[key]`. A live view would hand them a value that changes without
  // a render, so the provider subscribes here instead: one subscription for every reader of the record.
  const health = useStore(store, (current) => current)
  let timer: ReturnType<typeof setInterval> | undefined
  const dispatch = (event: ServerHealthEvent) =>
    (() => {
      const prev = current.current
      const result = transitionServerHealth(prev, event)

      // The selector builds new objects, which the store adopts and later updates in place.
      if (result.state.entries !== prev.entries) mutate(store, (d) => Object.assign(d, selectServerHealthRecord(result.state)))
      current.current = result.state
      setMachine(result.state)
      result.effects.forEach((effect) => {
        if (effect.type === "probe") {
          const settled = (answer: ServerProbeResult) =>
            dispatch({
              type: "probe.settled",
              key: effect.key,
              attempt: effect.attempt,
              result: answer,
            })
          void Promise.try(() => check(effect.http)).then(settled, () => settled(unreachable))
          return
        }
        if (effect.type === "notify.probe") return onProbe?.(effect.probe)
        if (effect.type === "waiters.resolve") return effect.resolvers.forEach((resolve) => resolve())
        clearInterval(timer)
        timer =
          effect.type === "timer.start"
            ? setInterval(
                () =>
                  dispatch({
                    type: "poll.due",
                  }),
                effect.intervalMs,
              )
            : undefined
      })
    })()

  // Solid read this accessor inside the effect and re-ran when a server appeared. React has no such tracking, so the
  // list's own signature is the dependency: a server arriving after the first render must start its probe.
  const synced = servers().map((conn) => `${ServerConnection.key(conn)}\0${healthInput(conn).type}`).join("\n")
  useEffect(() => {
    dispatch({
      type: "servers.synced",
      servers: servers().map(healthInput),
    })
  }, [synced])
  useEffect(() => {
    return () =>
      dispatch({
        type: "disposed",
      })
  }, [])
  return {
    status,
    /** The same record, read through a subscription so a render sees the answer that arrives after it. */
    health,
    /** Probes every server now instead of at the next poll; resolves when each has answered or left the list. */
    retry: () =>
      new Promise<void>((resolve) =>
        dispatch({
          type: "retry.requested",
          resolve,
        }),
      ),
  }
}
function healthInput(conn: ServerConnection.Any): ServerHealthInput {
  const key = ServerConnection.key(conn)
  if (conn.type !== "plugin")
    return {
      type: "endpoint",
      key,
      http: {
        url: conn.http.url,
        password: conn.http.password,
      },
      managed: false,
    }
  if (conn.status.type === "ready")
    return {
      type: "endpoint",
      key,
      http: conn.status.http,
      managed: conn.managed,
    }
  return {
    type: "staged",
    key,
    stage: conn.status.type,
  }
}
