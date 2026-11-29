/** @jsxImportSource react */
import { useEffect } from "react"
import { createStore, mutate, snapshot } from "@aicraft/ui/state"
import { useResizeObserver } from "@aicraft/ui/react"
import { Tooltip } from "@aicraft/ui/tooltip"
/** Reveals an ellipsized name on hover or focus; touch layouts wrap the complete name instead. */
export function TruncatedText(props: { text: string; class?: string }) {
  let label: HTMLSpanElement | undefined
  const store = createStore({
    truncated: false,
  })
  const measure = () => mutate(store, (d) => { d.truncated = !!label && label.scrollWidth > label.clientWidth })
  useResizeObserver(label, measure)
  useEffect(measure, [props.text])
  return (
    <Tooltip
      value={<span dir="auto">{props.text}</span>}
      disabled={!snapshot(store).truncated}
      // Focusable only while there is more to reveal; a -1 would still let a click focus the name.
      triggerTabIndex={snapshot(store).truncated ? 0 : undefined}
      className={`truncated-text ${props.class ?? ""}`}
      contentClass="truncated-text-tooltip"
    >
      <span ref={label} dir="auto" data-slot="truncated-text-label">
        {props.text}
      </span>
    </Tooltip>
  )
}
