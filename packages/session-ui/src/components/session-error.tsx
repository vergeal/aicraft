/** @jsxImportSource react */
import { useMemo } from "react"
import { Card } from "@aicraft/ui/card"
import { Icon } from "@aicraft/ui/icon"
import { LinkedText } from "./linked-text"

// Only a colon before the first URL ends a title, so a scheme or port never splits a URL.
function splitErrorMessage(message: string) {
  const url = message.search(/https?:\/\//)
  const separator = message.slice(0, url === -1 ? undefined : url).indexOf(":")
  if (separator === -1)
    return {
      title: "",
      detail: message,
    }
  return {
    title: message.slice(0, separator + 1),
    detail: message.slice(separator + 1),
  }
}
export function SessionErrorMessage(props: { message: string; links?: boolean }) {
  const content = useMemo(() => splitErrorMessage(props.message), [props.message])
  return (
    <>
      {content.title && <strong className="font-[530]">{content.title}</strong>}
      {props.links ? <LinkedText text={content.detail} /> : content.detail}
    </>
  )
}
export function SessionError(props: { message: string }) {
  const content = useMemo(() => splitErrorMessage(props.message), [props.message])
  return (
    <Card variant="error" className="error-card" data-kind="session-error-card" role="alert">
      {content.title ? (
        <>
          <div className="flex w-full min-w-0 items-center gap-2">
            <Icon name="circle-exclamation-solid" className="shrink-0 text-v2-state-fg-danger" />
            <strong data-slot="session-error-title">{content.title}</strong>
          </div>
          <div data-slot="session-error-detail">
            <LinkedText text={content.detail} />
          </div>
        </>
      ) : (
        <div className="flex w-full min-w-0 items-start gap-2">
          <Icon name="circle-exclamation-solid" className="shrink-0 text-v2-state-fg-danger" />
          <div className="min-w-0">
            <LinkedText text={content.detail} />
          </div>
        </div>
      )}
    </Card>
  )
}
