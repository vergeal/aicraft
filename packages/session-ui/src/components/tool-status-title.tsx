/** @jsxImportSource react */
import { useEffect, useMemo } from "react"
import { createStore } from "@aicraft/ui/react"
import { TextShimmer } from "@aicraft/ui/text-shimmer"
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
export function ToolStatusTitle(props: {
  active: boolean
  activeText: string
  doneText: string
  class?: string
  split?: boolean
}) {
  const split = useMemo(() => common(props.activeText, props.doneText), [])
  const suffix = useMemo(
    () => (props.split ?? true) && split.prefix.length >= 2 && split.active.length > 0 && split.done.length > 0,
    [split],
  )
  const prefixLen = useMemo(() => Array.from(split.prefix).length, [split])
  const activeTail = useMemo(() => (suffix ? split.active : props.activeText), [suffix, split])
  const doneTail = useMemo(() => (suffix ? split.done : props.doneText), [suffix, split])
  const [state, setState] = createStore({
    active: props.active,
    animating: false,
    width: undefined as string | undefined,
  })
  const width = () => state.width
  const active = () => state.active
  const animating = () => state.animating
  let activeRef: HTMLSpanElement | undefined
  let doneRef: HTMLSpanElement | undefined
  let widthRef: HTMLSpanElement | undefined
  let frame: number | undefined
  let finishTimer: ReturnType<typeof setTimeout> | undefined
  const finish = () => {
    if (frame !== undefined) cancelAnimationFrame(frame)
    if (finishTimer !== undefined) clearTimeout(finishTimer)
    frame = undefined
    finishTimer = undefined
    setState("animating", false)
    setState("width", undefined)
  }
  const animate = () => {
    const first = contentWidth(widthRef)
    const next = props.active
    finish()
    setState("active", next)
    if (!first) return
    setState("animating", true)
    setState("width", first)
    frame = requestAnimationFrame(() => {
      frame = undefined
      const last = contentWidth(next ? activeRef : doneRef)
      if (!last) {
        finish()
        return
      }
      if (first !== last) setState("width", last)
      finishTimer = setTimeout(finish, 600)
    })
  }
  useEffect(
    on([() => props.active, activeTail, doneTail], () => animate(), {
      defer: true,
    }),
  )
  useEffect(() => {
    return () => {
      finish()
    }
  }, [])
  return (
    <span
      data-component="tool-status-title"
      data-active={active() ? "true" : "false"}
      data-ready={animating() ? "true" : "false"}
      data-mode={suffix ? "suffix" : "swap"}
      className={props.class}
      aria-label={active() ? props.activeText : props.doneText}
    >
      {suffix ? (
        <span data-slot="tool-status-suffix">
          <span data-slot="tool-status-prefix">
            <TextShimmer text={split.prefix} active={active()} offset={0} />
          </span>
          <span
            data-slot="tool-status-tail"
            ref={widthRef}
            style={{
              width: width(),
            }}
          >
            {(animating() || active()) && (
              <span data-slot="tool-status-active" ref={activeRef}>
                <TextShimmer text={activeTail} active={active()} offset={prefixLen} />
              </span>
            )}
            {(animating() || !active()) && (
              <span data-slot="tool-status-done" ref={doneRef}>
                <TextShimmer text={doneTail} active={false} offset={prefixLen} />
              </span>
            )}
          </span>
        </span>
      ) : (
        <span
          data-slot="tool-status-swap"
          ref={widthRef}
          style={{
            width: width(),
          }}
        >
          {(animating() || active()) && (
            <span data-slot="tool-status-active" ref={activeRef}>
              <TextShimmer text={activeTail} active={active()} offset={0} />
            </span>
          )}
          {(animating() || !active()) && (
            <span data-slot="tool-status-done" ref={doneRef}>
              <TextShimmer text={doneTail} active={false} offset={0} />
            </span>
          )}
        </span>
      )}
    </span>
  )
}
