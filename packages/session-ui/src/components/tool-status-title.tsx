/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { TextShimmer } from "@aicraft/ui/text-shimmer"

/** The characters both texts share at the start, and each one's remainder. */
function common(active: string, done: string) {
  const a = Array.from(active)
  const b = Array.from(done)
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return {
    prefix: a.slice(0, i).join(""),
    active: a.slice(i).join(""),
    done: b.slice(i).join(""),
  }
}

function contentWidth(el: HTMLSpanElement | undefined) {
  if (!el) return
  return `${Math.ceil(el.getBoundingClientRect().width)}px`
}

/**
 * The status line of a running tool: while it runs only the active text shows, and on completion the text it shares
 * with the done text stays put while the tails swap, measured so the row does not jump.
 */
export function ToolStatusTitle(props: {
  active: boolean
  activeText: string
  doneText: string
  class?: string
  split?: boolean
}) {
  const split = common(props.activeText, props.doneText)
  const suffix = (props.split ?? true) && split.prefix.length >= 2 && split.active.length > 0 && split.done.length > 0
  const prefixLen = Array.from(split.prefix).length
  const activeTail = suffix ? split.active : props.activeText
  const doneTail = suffix ? split.done : props.doneText
  const [animating, setAnimating] = useState(false)
  const [width, setWidth] = useState<string | undefined>(undefined)
  const activeRef = useRef<HTMLSpanElement>(null)
  const doneRef = useRef<HTMLSpanElement>(null)
  const widthRef = useRef<HTMLSpanElement>(null)
  const frame = useRef<number | undefined>(undefined)
  const finishTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const finish = () => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    if (finishTimer.current !== undefined) clearTimeout(finishTimer.current)
    frame.current = undefined
    finishTimer.current = undefined
    setAnimating(false)
    setWidth(undefined)
  }

  // Measured before the swap: the width the row has now is where the new text animates from.
  const first = contentWidth(widthRef.current ?? undefined)
  const previous = useRef<string | undefined>(undefined)
  useEffect(() => {
    // The first render only records what it started with; the animation belongs to a change.
    if (previous.current === undefined) {
      previous.current = props.active ? props.activeText : props.doneText
      return
    }
    if (!first) return
    setAnimating(true)
    setWidth(first)
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined
      const last = contentWidth((props.active ? activeRef.current : doneRef.current) ?? undefined)
      if (!last) {
        finish()
        return
      }
      if (first !== last) setWidth(last)
      finishTimer.current = setTimeout(finish, 600)
    })
  }, [props.active, activeTail, doneTail])

  useEffect(() => finish, [])
  return (
    <span
      data-component="tool-status-title"
      data-active={props.active ? "true" : "false"}
      data-ready={animating ? "true" : "false"}
      data-mode={suffix ? "suffix" : "swap"}
      className={props.class}
      aria-label={props.active ? props.activeText : props.doneText}
    >
      {suffix ? (
        <span data-slot="tool-status-suffix">
          <span data-slot="tool-status-prefix">
            <TextShimmer text={split.prefix} active={props.active} offset={0} />
          </span>
          <span data-slot="tool-status-tail" ref={widthRef} style={{ width }}>
            {(animating || props.active) && (
              <span data-slot="tool-status-active" ref={activeRef}>
                <TextShimmer text={activeTail} active={props.active} offset={prefixLen} />
              </span>
            )}
            {(animating || !props.active) && (
              <span data-slot="tool-status-done" ref={doneRef}>
                <TextShimmer text={doneTail} active={false} offset={prefixLen} />
              </span>
            )}
          </span>
        </span>
      ) : (
        <span data-slot="tool-status-swap" ref={widthRef} style={{ width }}>
          {(animating || props.active) && (
            <span data-slot="tool-status-active" ref={activeRef}>
              <TextShimmer text={activeTail} active={props.active} offset={0} />
            </span>
          )}
          {(animating || !props.active) && (
            <span data-slot="tool-status-done" ref={doneRef}>
              <TextShimmer text={doneTail} active={false} offset={0} />
            </span>
          )}
        </span>
      )}
    </span>
  )
}
