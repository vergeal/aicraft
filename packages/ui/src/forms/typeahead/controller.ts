/** @jsxImportSource react */
import { useEffect, useId, useState } from "react"
/** The active row, keys and combobox ids for a search input above a list of options. */
export function createTypeahead<T>(props: {
  items: T[]
  key: (item: T) => string
  /** Rows on screen that the current query has not confirmed. The user's choice never rests on one. */
  stale?: boolean
  onSelect: (item: T) => void
  onClose?: () => void
}) {
  const id = useId()
  const [active, setActive] = useState<string>()
  const chosen = props.items.find((item) => props.key(item) === active && !props.stale)

  // The user's choice holds while it is among the confirmed rows; once it leaves, the first row is active again.
  useEffect(() => {
    if (active !== undefined && chosen === undefined) setActive(undefined)
  }, [active, chosen])

  const activeItem = chosen ?? props.items[0]
  const optionID = (item: T) => `${id}-${encodeURIComponent(props.key(item))}`
  return {
    activeItem,
    setActive,
    listID: `${id}-list`,
    optionID,
    activeID: activeItem === undefined ? undefined : optionID(activeItem),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.isComposing) return
      const items = props.items
      // Modified arrows belong to the input: Shift selects text, Ctrl and the rest are the platform's.
      const plain = !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
      const delta = !plain ? 0 : event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0

      if (delta !== 0 || event.key === "Enter" || (event.key === "Escape" && props.onClose)) {
        event.preventDefault()
        event.stopPropagation()
      }

      if (delta !== 0 && items.length > 0) {
        const index = items.findIndex((item) => item === activeItem)
        setActive(props.key(items[(index + delta + items.length) % items.length]!))
      }

      const item = activeItem
      if (event.key === "Enter" && item !== undefined) props.onSelect(item)
      if (event.key === "Escape") props.onClose?.()
    },
  }
}
