/** @jsxImportSource react */
import { CSSProperties, useEffect, useRef, useState } from "react"
import { useSpring } from "./motion-spring"
import { useResizeObserver } from "../react"
type StyleVariables = Record<`--${string}`, string | number | undefined>
export function TextStrikethrough(props: {
  /** Whether the strikethrough is active (line drawn across). */
  active: boolean
  /** The text to display. Rendered twice internally (base + decoration overlay). */
  text: string
  /** Spring visual duration in seconds. Default 0.35. */
  visualDuration?: number
  className?: string
  style?: CSSProperties
}) {
  const progress = useSpring(() => (props.active ? 1 : 0), {
    visualDuration: props.visualDuration ?? 0.35,
    bounce: 0,
  })
  const [textWidth, setTextWidth] = useState(0)
  const [containerWidth, setContainerWidth] = useState(0)
  const base = useRef<HTMLSpanElement>(null)
  const container = useRef<HTMLSpanElement>(null)
  const measure = () => {
    if (base.current) setTextWidth(base.current.scrollWidth)
    if (container.current) setContainerWidth(container.current.offsetWidth)
  }
  useResizeObserver(() => [container.current], measure)
  useEffect(measure, [props.text])

  // Revealed pixels from left = progress * textWidth
  const revealed = textWidth > 0 ? progress * textWidth : 0

  // Overlay clip: hide everything to the right of revealed area
  const overlayClip = () => {
    if (containerWidth <= 0 || textWidth <= 0) return `inset(0 ${(1 - progress) * 100}% 0 0)`
    return `inset(0 ${Math.max(0, containerWidth - revealed)}px 0 0)`
  }

  // Base clip: hide everything to the left of revealed area (complementary)
  const baseClip = () => (revealed <= 0.5 ? "none" : `inset(0 0 0 ${revealed}px)`)
  return (
    <span
      data-component="text-strikethrough"
      className={props.className}
      style={{ display: "grid", ...props.style }}
      ref={container}
    >
      <span
        ref={base}
        style={
          {
            gridArea: "1 / 1",
            clipPath: baseClip(),
          } as CSSProperties & StyleVariables
        }
      >
        {props.text}
      </span>
      <span
        aria-hidden="true"
        style={
          {
            gridArea: "1 / 1",
            textDecoration: "line-through",
            pointerEvents: "none",
            clipPath: overlayClip(),
          } as CSSProperties & StyleVariables
        }
      >
        {props.text}
      </span>
    </span>
  )
}
