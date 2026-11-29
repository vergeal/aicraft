/** @jsxImportSource react */
import { clsx } from "clsx"
import { Match } from "effect"
import { useEffect, useMemo } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useCurrentRoute } from "@/shell/state/layout"
import { useTabs } from "@/shell/tabs/tabs"
import { Contribution } from "./render"
import { usePluginServers } from "./servers"

/**
 * Keeps the routed session or draft mounted and lets its server's plugin cover it while the
 * server is not ready.
 */
export function PluginServerCover(props: ParentProps) {
  const servers = usePluginServers()
  const route = useCurrentRoute()
  const tabs = useTabs()
  const covered = useMemo(() => {
    const current = route()
    const key = Match.value(current).pipe(
      Match.when(
        {
          type: "session",
        },
        (session) => session.server,
      ),
      Match.when(
        {
          type: "draft",
        },
        (draft) => tabs.store.find((tab) => tab.type === "draft" && tab.draftID === draft.draftID)?.server,
      ),
      Match.orElse(() => undefined),
    )
    if (!key) return
    const source = servers.entry(key)
    if (!source?.entry.cover || source.entry.state === "ready") return
    return source.key
  }, [])
  const tab = () => {
    const current = route()
    if (current.type === "session") return `${current.server}:${current.sessionId}`
    if (current.type === "draft") return current.draftID
    return ""
  }
  return (
    <div className="relative flex size-full min-h-0 min-w-0 flex-col">
      {/* Keep the route mounted so reconnecting preserves its draft and local UI state. */}
      <div
        className="flex size-full min-h-0 min-w-0 flex-col"
        className={clsx({
          invisible: !!covered,
        })}
        inert={!!covered}
        aria-hidden={covered ? true : undefined}
      >
        {props.children}
      </div>
      {covered &&
        (() => {
          const source = servers.entry(covered)
          const cover = source?.entry.cover
          if (!source || !cover) return null
          return (
            <div className="absolute inset-0">
              <Contribution plugin={source.plugin}>
                {() =>
                  cover({
                    get tab() {
                      return tab()
                    },
                  })
                }
              </Contribution>
            </div>
          )
        })()}
    </div>
  )
}

/** Tells main the server endpoints so main plugins can reach them. */
export function PluginServerEndpoints() {
  const servers = useServers()
  const bridge = usePlatform().plugins
  if (bridge) {
    const sent = {
      value: "",
    }
    useEffect(() => {
      const endpoints = servers.list.flatMap((conn) => {
        // Main knows the built-in server first-hand; a contributed server has no endpoint until it is ready.
        const http = ServerConnection.http(conn)
        if (conn.type === "sidecar" || !http) return []
        const endpoint = {
          id: ServerConnection.key(conn),
          url: http.url,
        }
        return [
          http.password
            ? {
                ...endpoint,
                password: http.password,
              }
            : endpoint,
        ]
      })
      const value = JSON.stringify(endpoints)
      if (value === sent.value) return
      sent.value = value
      bridge.configure(endpoints)
    }, [])
  }
  return null
}
