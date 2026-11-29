/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { FileIcon } from "@aicraft/ui/file-icon"
import { Icon } from "@aicraft/ui/icon"
import { useI18n } from "@aicraft/ui/context/i18n"
import { getFilenameTruncated } from "@aicraft/util/path"
import { Tooltip } from "@aicraft/ui/tooltip"
import { AttachmentCard } from "./attachment-card"

/**
 * What a comment is about: lines of a file, a labelled subject such as an element picked in a page, or quoted text.
 * A quote from outside the timeline names its source, such as a terminal.
 */
export type CommentCardTarget =
  | {
      type: "file"
      path: string
      selection?: {
        startLine: number
        endLine: number
      }
    }
  | {
      type: "note"
      label: string
      icon: string
      title?: string
      subtitle?: string
    }
  | {
      type: "quote"
      text: string
      source?: {
        label: string
        icon: string
      }
    }
export function commentCardTarget(
  comment:
    | {
        type?: "file"
        path: string
        selection?: {
          startLine: number
          endLine: number
        }
      }
    | {
        type: "note"
        label: string
        icon: string
        title?: string
        subtitle?: string
      }
    | {
        type: "quote"
        text: string
        source?: {
          label: string
          icon: string
        }
      },
): CommentCardTarget {
  if (comment.type === "note")
    return {
      type: "note",
      label: comment.label,
      icon: comment.icon,
      title: comment.title,
      subtitle: comment.subtitle,
    }
  if (comment.type === "quote")
    return {
      type: "quote",
      text: comment.text,
      source: comment.source,
    }
  return {
    type: "file",
    path: comment.path,
    selection: comment.selection,
  }
}
const QUOTE_PREVIEW_LENGTH = 200
const QUOTE_TOOLTIP_LENGTH = 600
export function quoteTooltip(quote: { text: string; comment?: string }) {
  const text = quote.text.length > QUOTE_TOOLTIP_LENGTH ? `${quote.text.slice(0, QUOTE_TOOLTIP_LENGTH)}…` : quote.text
  return quote.comment ? `${quote.comment}\n\n${text}` : text
}
export function CommentCard(props: {
  comment: string
  target: CommentCardTarget
  active?: boolean
  title?: string
  tooltip?: boolean
  wide?: boolean
  onClick?: () => void
}) {
  const i18n = useI18n()
  const title = useRef<HTMLSpanElement>(null)
  const [truncated, setTruncated] = useState(false)
  const quote = props.target.type === "quote" ? props.target.text.slice(0, QUOTE_PREVIEW_LENGTH) : undefined
  const source = props.target.type === "quote" ? props.target.source : undefined
  const note = props.target.type === "note" ? props.target : undefined
  const subtitle = note?.subtitle?.trim() || note?.label
  const heading = note
    ? props.comment.trim()
      ? props.comment
      : note.title?.trim() || note.label
    : props.comment || (quote ?? "")
  const tooltipDisabled =
    !props.tooltip || (!truncated && !(note && !props.comment.trim()) && !(props.target.type === "quote" && props.comment))
  useEffect(() => {
    const element = title.current
    if (!element) return
    const sync = () => setTruncated(element.scrollWidth > element.clientWidth)
    const measure = () => requestAnimationFrame(sync)
    const observer = new ResizeObserver(sync)
    observer.observe(element)
    measure()
    void document.fonts?.ready.then(measure)
    return () => observer.disconnect()
  }, [])

  const body = (() => {
    if (props.target.type === "file")
      return (
        <>
          <FileIcon
            node={{
              path: props.target.path,
              type: "file",
            }}
          />
          <span>
            {getFilenameTruncated(props.target.path, 14)}
            {props.target.selection &&
              (props.target.selection.startLine === props.target.selection.endLine
                ? `:${props.target.selection.startLine}`
                : `:${props.target.selection.startLine}-${props.target.selection.endLine}`)}
          </span>
        </>
      )
    if (props.target.type === "note")
      return (
        <>
          <Icon name={props.target.icon} />
          <span data-slot="attachment-card-label" dir="ltr">
            {subtitle}
          </span>
        </>
      )
    if (!quote) return null
    return (
      <>
        <span data-slot="comment-card-quote">
          <Icon name={source?.icon ?? "outline-quote"} />
          <span data-slot="attachment-card-label" dir="auto">
            {props.comment ? quote : (source?.label ?? i18n.t("ui.commentCard.quote"))}
          </span>
        </span>
        {props.onClick && (
          <span data-slot="comment-card-action" data-commented={props.comment ? "" : undefined}>
            <Icon name="comment" />
            <span data-slot="attachment-card-label">
              {props.comment ? i18n.t("ui.commentCard.editComment") : i18n.t("ui.commentCard.addComment")}
            </span>
          </span>
        )}
      </>
    )
  })()

  return (
    <Tooltip
      placement="top"
      delayDuration={1000}
      value={<>{props.title ?? (note && !props.comment.trim() ? `${heading}\n${subtitle}` : heading)}</>}
      disabled={tooltipDisabled}
      className={props.wide ? "w-full" : undefined}
      contentStyle={{ maxWidth: "320px", whiteSpace: "pre-wrap" }}
    >
      <AttachmentCard
        title={heading}
        active={props.active}
        clickable={!!props.onClick}
        wide={props.wide}
        surface="base"
        titleRef={(element) => {
          title.current = element
        }}
        onClick={props.onClick}
      >
        {body}
      </AttachmentCard>
    </Tooltip>
  )
}
