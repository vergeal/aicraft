/** @jsxImportSource react */
import { CSSProperties, useEffect, useRef, useState } from "react"
const px = (value: number | string | undefined, fallback: number) => {
  if (typeof value === "number") return `${value}px`
  if (typeof value === "string") return value
  return `${fallback}px`
}
const ms = (value: number | string | undefined, fallback: number) => {
  if (typeof value === "number") return `${value}ms`
  if (typeof value === "string") return value
  return `${fallback}ms`
}
const pct = (value: number | undefined, fallback: number) => `${value ?? fallback}%`
type StyleVariables = Record<`--${string}`, string | number | undefined>
export function TextReveal(props: {
  text?: string
  className?: string
  duration?: number | string
  /** Gradient edge softness as a percentage of the mask (0 = hard wipe, 17 = soft). */
  edge?: number
  /** Optional small vertical travel for entering text (px). Default 0. */
  travel?: number | string
  spring?: string
  springSoft?: string
  growOnly?: boolean
  truncate?: boolean
}) {
  const [current, setCurrent] = useState(props.text)
  const [leaving, setLeaving] = useState<string>()
  const [width, setWidth] = useState("auto")
  const [ready, setReady] = useState(false)
  const [swapping, setSwapping] = useState(false)
  const entering = useRef<HTMLSpanElement>(null)
  const out = useRef<HTMLSpanElement>(null)
  const root = useRef<HTMLSpanElement>(null)
  const frame = useRef<number | undefined>(undefined)
  const previous = useRef(props.text)
  const win = () => entering.current?.scrollWidth ?? 0
  const wout = () => out.current?.scrollWidth ?? 0
  const widen = (next: number) => {
    if (next <= 0) return
    if (props.growOnly ?? true) {
      const before = Number.parseFloat(width)
      if (Number.isFinite(before) && next <= before) return
    }
    setWidth(`${next}px`)
  }
  useEffect(() => {
    const next = props.text
    const before = previous.current
    previous.current = next
    if (next === before) return
    if (typeof next === "string" && typeof before === "string" && next.startsWith(before)) {
      setCurrent(next)
      widen(win())
      return
    }
    setSwapping(true)
    setLeaving(before)
    setCurrent(next)
    if (typeof requestAnimationFrame !== "function") {
      widen(Math.max(win(), wout()))
      setSwapping(false)
      return
    }
    if (frame.current !== undefined && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      widen(Math.max(win(), wout()))
      // Reading layout flushes the swap so the width transition starts from the new text.
      void root.current?.offsetHeight
      setSwapping(false)
      frame.current = undefined
    })
  }, [props.text])
  useEffect(() => {
    widen(win())
    const fonts = typeof document !== "undefined" ? document.fonts : undefined
    if (typeof requestAnimationFrame !== "function") {
      setReady(true)
      return
    }
    if (!fonts) {
      requestAnimationFrame(() => setReady(true))
      return
    }
    void fonts.ready.finally(() => {
      widen(win())
      requestAnimationFrame(() => setReady(true))
    })
    // Runs once: the first width measurement and the font load both belong to mounting this text.
  }, [])
  useEffect(() => {
    return () => {
      if (frame.current === undefined || typeof cancelAnimationFrame !== "function") return
      cancelAnimationFrame(frame.current)
    }
  }, [])
  return (
    <span
      ref={root}
      data-component="text-reveal"
      data-ready={ready ? "true" : "false"}
      data-swapping={swapping ? "true" : "false"}
      data-truncate={props.truncate ? "true" : "false"}
      className={props.className}
      aria-label={props.text ?? ""}
      style={
        {
          "--text-reveal-duration": ms(props.duration, 450),
          "--text-reveal-edge": pct(props.edge, 17),
          "--text-reveal-travel": px(props.travel, 0),
          "--text-reveal-spring": props.spring ?? "cubic-bezier(0.34, 1.08, 0.64, 1)",
          "--text-reveal-spring-soft": props.springSoft ?? "cubic-bezier(0.34, 1, 0.64, 1)",
        } as CSSProperties & StyleVariables
      }
    >
      <span data-slot="text-reveal-track" style={{ width: props.truncate ? "100%" : width }}>
        <span data-slot="text-reveal-entering" ref={entering}>
          {current ?? "\u00A0"}
        </span>
        <span data-slot="text-reveal-leaving" ref={out}>
          {leaving ?? "\u00A0"}
        </span>
      </span>
    </span>
  )
}
