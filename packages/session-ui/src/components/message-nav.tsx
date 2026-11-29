/** @jsxImportSource react */
import { createPortal } from "react-dom"
import type { FileDiffInfo, SessionMessageUser } from "@aicraft/client/promise"
import * as HoverCard from "@radix-ui/react-hover-card"
import { ComponentProps, useMemo, useState } from "react"
import { useI18n } from "@aicraft/ui/context/i18n"
export function MessageNav({
  messages,
  current,
  size,
  onMessageSelect,
  getLabel,
  getChanges,
  className,
  ...others
}: ComponentProps<"ul"> & {
  messages: SessionMessageUser[]
  current?: SessionMessageUser
  size: "normal" | "compact"
  onMessageSelect: (message: SessionMessageUser) => void
  getLabel?: (message: SessionMessageUser) => string | undefined
  getChanges?: (message: SessionMessageUser) => FileDiffInfo[] | undefined
}) {
  const i18n = useI18n()
  const [hovercardOpen, setHovercardOpen] = useState(false)
  const selectMessage = (message: SessionMessageUser) => {
    setHovercardOpen(false)
    onMessageSelect(message)
  }
  const content = (className?: string) => (
    <ul role="list" data-component="message-nav" data-size={size} className={className} {...others}>
      {messages.map((message) => {
        const handleClick = () => selectMessage(message)
        const handleKeyPress = (event: KeyboardEvent) => {
          if (event.key !== "Enter" && event.key !== " ") return
          event.preventDefault()
          selectMessage(message)
        }
        return (
          <li data-slot="message-nav-item">
            {size === "compact" ? (
              <div
                data-slot="message-nav-tick-button"
                data-active={message.id === current?.id || undefined}
                role="button"
                tabIndex={0}
                onClick={handleClick}
                onKeyDown={handleKeyPress}
              >
                <div data-slot="message-nav-tick-line" />
              </div>
            ) : size === "normal" ? (
              <button data-slot="message-nav-message-button" onClick={handleClick} onKeyDown={handleKeyPress}>
                <MessageDiffBars changes={getChanges?.(message) ?? []} />
                <div data-slot="message-nav-title-preview" data-active={message.id === current?.id || undefined}>
                  {getLabel?.(message) ? getLabel?.(message) : i18n.t("ui.messageNav.newMessage")}
                </div>
              </button>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
  return size === "compact" ? (
    <HoverCard
      open={hovercardOpen}
      onOpenChange={setHovercardOpen}
      openDelay={0}
      closeDelay={120}
      placement="right-start"
      gutter={8}
      overflowPadding={24}
      fitViewport
    >
      <HoverCard.Trigger as="div" data-component="message-nav-hovercard" className={className}>
        {content()}
      </HoverCard.Trigger>
      {createPortal(
        <HoverCard.Content data-slot="message-nav-hovercard-content">
          <MessageNav {...props} size="normal" className="" onMessageSelect={selectMessage} />
        </HoverCard.Content>,
        document.body,
      )}
    </HoverCard>
  ) : size === "normal" ? (
    content(className)
  ) : null
}
function MessageDiffBars(props: {
  changes: {
    additions: number
    deletions: number
  }[]
}) {
  const additions = useMemo(() => props.changes.reduce((total, diff) => total + diff.additions, 0), [])
  const deletions = useMemo(() => props.changes.reduce((total, diff) => total + diff.deletions, 0), [])
  const colors = useMemo(() => {
    const added = additions
    const deleted = deletions
    if (added === 0 && deleted === 0) return Array(5).fill("var(--icon-weak-base)")
    if (added + deleted < 5) {
      return [
        ...Array(added > 0 ? 1 : 0).fill("var(--icon-diff-add-base)"),
        ...Array(deleted > 0 ? 1 : 0).fill("var(--icon-diff-delete-base)"),
        ...Array(5 - (added > 0 ? 1 : 0) - (deleted > 0 ? 1 : 0)).fill("var(--icon-weak-base)"),
      ]
    }
    const total = added + deleted
    const ratio = added > deleted ? added / deleted : deleted / added
    const colored = total < 20 || ratio < 4 ? 4 : 5
    const addedRaw = (added / total) * colored
    const deletedRaw = (deleted / total) * colored
    const addedBars =
      added === 0 ? 0 : Math.min(added <= 5 ? 1 : added <= 10 ? 2 : colored, Math.max(1, Math.round(addedRaw)))
    const deletedBars =
      deleted === 0 ? 0 : Math.min(deleted <= 5 ? 1 : deleted <= 10 ? 2 : colored, Math.max(1, Math.round(deletedRaw)))
    const overflow = Math.max(0, addedBars + deletedBars - colored)
    const adjustedAdded = overflow > 0 && addedRaw > deletedRaw ? addedBars - overflow : addedBars
    const adjustedDeleted = overflow > 0 && addedRaw <= deletedRaw ? deletedBars - overflow : deletedBars
    return [
      ...Array(adjustedAdded).fill("var(--icon-diff-add-base)"),
      ...Array(adjustedDeleted).fill("var(--icon-diff-delete-base)"),
      ...Array(5 - adjustedAdded - adjustedDeleted).fill("var(--icon-weak-base)"),
    ]
  }, [additions, deletions])
  return (
    <svg data-slot="message-nav-diff-bars" viewBox="0 0 18 14" aria-hidden="true">
      {colors.slice(0, 5).map((color, index) => (
        <rect x={index() * 4} width="2" height="14" rx="1" fill={color} />
      ))}
    </svg>
  )
}
