/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { useMemo } from "react"
import { ErrorPage } from "@/shell/errors/error"
import { useLanguage } from "@/runtime/i18n/language"
import { useServer } from "@/runtime/server/current"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { isServerIncompatible } from "@/runtime/server/health-machine"
import { useTabs } from "@/shell/tabs/tabs"
import { isSessionNotFoundError } from "@/runtime/server/errors"
import { ServerUnavailablePanel } from "./server-unavailable-panel"
export function SessionErrorFallback(props: { error: unknown; sessionID?: string; serverKey?: ServerConnection.Key }) {
  const activeServer = useServer()
  const tabs = useTabs()
  const closeSession = () => {
    if (!props.sessionID) return
    tabs.removeSessionTab({
      server: activeServer.key,
      sessionId: props.sessionID,
    })
  }
  return !isServerIncompatible(activeServer.health) ? (
    (props.sessionID && isSessionNotFoundError(props.error, props.sessionID) ? props.sessionID : undefined) ? (
      <SessionNotFoundPanel
        sessionID={
          props.sessionID && isSessionNotFoundError(props.error, props.sessionID) ? props.sessionID : undefined
        }
        serverKey={props.serverKey ?? activeServer.key}
      />
    ) : (
      <ErrorPage error={props.error} />
    )
  ) : (
    <ServerUnavailablePanel reason="incompatible" onClose={props.sessionID ? closeSession : undefined} />
  )
}
export function SessionNotFoundPanel(props: {
  sessionID: string
  serverKey: ServerConnection.Key
  onRetry?: () => void
}) {
  const language = useLanguage()
  const server = useServers()
  const tabs = useTabs()
  const displayServer = useMemo(() => {
    const conn = server.list.find((item) => ServerConnection.key(item) === props.serverKey)
    return conn ? server.label(conn) : props.serverKey
  }, [])
  return (
    <div className="flex-1 min-h-0 overflow-hidden">
      <div className="h-full px-6 pb-42 -mt-4 flex flex-col items-center justify-center text-center gap-4">
        <div className="flex flex-col items-center gap-2">
          <div className="text-16-medium text-text max-w-md">{language.t("session.error.notFound")}</div>
          <div className="text-13-regular text-text-weak max-w-md">
            {language.t("session.error.notFound.description")}
          </div>
        </div>
        <div className="max-w-full flex flex-col items-center gap-1">
          <div className="max-w-full text-11-regular text-text-faint break-all">{displayServer}</div>
          <code className="max-w-full rounded-[4px] px-1 py-0.5 font-mono text-xs font-medium leading-4 text-text-base break-all bg-[color-mix(in_oklch,var(--v2-text-text-base)_8%,transparent)]">
            {props.sessionID}
          </code>
        </div>
        <div className="flex items-center gap-2">
          {props.onRetry && (
            <Button variant="neutral" size="normal" icon="refresh" onClick={() => props.onRetry?.()}>
              {language.t("common.retry")}
            </Button>
          )}
          <Button
            variant="neutral"
            size="normal"
            icon="xmark-small"
            onClick={() =>
              tabs.removeSessionTab({
                server: props.serverKey,
                sessionId: props.sessionID,
              })
            }
          >
            {language.t("session.error.notFound.closeTab")}
          </Button>
        </div>
      </div>
    </div>
  )
}
