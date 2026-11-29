/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { useResizeObserver } from "../react"
import { Tooltip } from "@aicraft/ui/tooltip"
import "./truncated-text.css"

/** Reveals an ellipsized name on hover or focus; touch layouts wrap the complete name instead. */
export function TruncatedText(props: { text: string; className?: string }) {
  const label = useRef<HTMLSpanElement>(null)
  const [truncated, setTruncated] = useState(false)
  const measure = () => {
    const element = label.current
    setTruncated(!!element && element.scrollWidth > element.clientWidth)
  }
  useResizeObserver(() => [label.current], measure)
  useEffect(measure, [props.text])
  return (
    <Tooltip
      value={<span dir="auto">{props.text}</span>}
      disabled={!truncated}
      // Focusable only while there is more to reveal; a -1 would still let a click focus the name.
      triggerTabIndex={truncated ? 0 : undefined}
      className={`truncated-text ${props.className ?? ""}`}
      contentClass="truncated-text-tooltip"
    >
      <span ref={label} dir="auto" data-slot="truncated-text-label">
        {props.text}
      </span>
    </Tooltip>
  )
}
