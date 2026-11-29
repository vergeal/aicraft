/** @jsxImportSource react */
import { useEffect, useMemo, useState } from "react"
import type { SessionStatus } from "@aicraft/client/promise"
import { useI18n } from "@aicraft/ui/context/i18n"
import { Card } from "@aicraft/ui/card"
import { Icon } from "@aicraft/ui/icon"
import { TextShimmer } from "@aicraft/ui/text-shimmer"
import { Tooltip } from "@aicraft/ui/tooltip"
import { SessionErrorMessage } from "./session-error"
export function SessionRetry(props: { status: SessionStatus; show?: boolean }) {
  const i18n = useI18n()
  const retry = useMemo(() => {
    if (props.status.type !== "retry") return
    return props.status
  }, [])
  const [seconds, setSeconds] = useState(0)
  useEffect(
    on(retry, (current) => {
      if (!current) return
      const update = () => {
        const next = retry?.next
        if (!next) return
        setSeconds(Math.round((next - Date.now()) / 1000))
      }
      update()
      const timer = setInterval(update, 1000)
      useEffect(() => {
        return () => clearInterval(timer)
      }, [])
    }),
  )
  const message = useMemo(() => {
    const current = retry
    if (!current) return ""
    if (current.message.includes("exceeded your current quota") && current.message.includes("gemini")) {
      return i18n.t("ui.sessionTurn.retry.geminiHot")
    }
    if (current.message.length > 80) return current.message.slice(0, 80) + "…"
    return current.message
  }, [retry])
  const info = useMemo(() => {
    const current = retry
    if (!current) return ""
    const count = Math.max(0, seconds)
    if (count > 0)
      return i18n.plural("ui.sessionTurn.retry.attemptWaiting", count, {
        attempt: current.attempt,
      })
    return i18n.t("ui.sessionTurn.retry.attemptRetryingNow", {
      attempt: current.attempt,
    })
  }, [retry, seconds])
  return (
    retry &&
    (props.show ?? true) && (
      <div data-slot="session-turn-retry" className="w-full min-w-0">
        <Card variant="error" className="error-card" data-kind="session-retry-card">
          <div className="flex w-full items-start gap-2">
            <Icon name="outline-hexagonal-warning" className="shrink-0 text-v2-state-fg-danger" />
            <div className="min-w-0 flex-1">
              <Tooltip
                appearance="large"
                contentClass="max-w-80 break-words"
                value={retry?.message ?? ""}
                placement="top"
              >
                <div data-slot="session-turn-retry-message" className="cursor-help truncate">
                  <SessionErrorMessage message={message} />
                </div>
              </Tooltip>
              {info && (
                <div data-slot="session-turn-retry-info">
                  <TextShimmer text={info} active />
                </div>
              )}
            </div>
          </div>
        </Card>
      </div>
    )
  )
}
