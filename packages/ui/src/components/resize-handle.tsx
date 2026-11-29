/** @jsxImportSource react */
import { clsx } from "clsx"
import { HTMLAttributes } from "react"
export interface ResizeHandleProps extends Omit<HTMLAttributes<HTMLDivElement>, "onResize"> {
  direction: "horizontal" | "vertical"
  edge?: "start" | "end"
  size: number
  min: number
  max: number
  onResize: (size: number) => void
  onCollapse?: () => void
  /** Called while dragging when size crosses `collapseThreshold`. */
  onCollapseChange?: (collapsed: boolean) => void
  collapseThreshold?: number
  /** Called with true on the first move of a drag and with false when it ends; a click without moving calls neither. */
  onDraggingChange?: (dragging: boolean) => void
}
export function ResizeHandle({
  direction,
  edge,
  size,
  min,
  max,
  onResize,
  onCollapse,
  onCollapseChange,
  collapseThreshold,
  onDraggingChange,
  className,
  classList,
  ...rest
}: ResizeHandleProps) {
  const handleMouseDown = (e: MouseEvent) => {
    if (e.detail > 1) return
    e.preventDefault()
    const handle = e.currentTarget instanceof HTMLElement ? e.currentTarget : undefined
    const edge = edge ?? (direction === "vertical" ? "start" : "end")
    const start = direction === "horizontal" ? e.clientX : e.clientY
    const rtl =
      direction === "horizontal" &&
      e.currentTarget instanceof Element &&
      getComputedStyle(e.currentTarget).direction === "rtl"
    const startSize = size
    const min = min
    const max = max
    const threshold = collapseThreshold ?? 0
    const onResize = onResize
    const onCollapse = onCollapse
    const onCollapseChange = onCollapseChange
    const onDraggingChange = onDraggingChange
    let current = startSize
    let collapsed = false
    let moved = false
    let ended = false
    document.body.style.userSelect = "none"
    document.body.style.overflow = "hidden"
    document.body.style.cursor = direction === "horizontal" ? "col-resize" : "row-resize"
    handle?.setAttribute("data-dragging", "")
    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!moved) {
        moved = true
        onDraggingChange?.(true)
      }
      const pos = direction === "horizontal" ? moveEvent.clientX : moveEvent.clientY
      const delta =
        direction === "vertical"
          ? edge === "end"
            ? pos - start
            : start - pos
          : (edge === "start") !== rtl
            ? start - pos
            : pos - start
      current = startSize + delta
      const nextCollapsed = threshold > 0 && current < threshold
      if (nextCollapsed !== collapsed) {
        collapsed = nextCollapsed
        onCollapseChange?.(collapsed)
      }
      onResize(Math.min(max, Math.max(min, current)))
    }
    const onMouseUp = () => {
      if (ended) return
      ended = true
      document.body.style.userSelect = ""
      document.body.style.overflow = ""
      document.body.style.cursor = ""
      handle?.removeAttribute("data-dragging")
      document.removeEventListener("mousemove", onMouseMove)
      document.removeEventListener("mouseup", onMouseUp)
      handle?.removeEventListener("pointercancel", onMouseUp)
      handle?.removeEventListener("lostpointercapture", onMouseUp)
      window.removeEventListener("blur", onMouseUp)
      if (moved) onDraggingChange?.(false)
      if (collapsed) {
        onCollapse?.()
        return
      }
      onCollapseChange?.(false)
    }
    document.addEventListener("mousemove", onMouseMove)
    document.addEventListener("mouseup", onMouseUp)
    // A release the pointer never reports — the window loses focus, the pointer leaves the window, the capture is
    // taken away — must still end the drag: callers derive state from it, and a drag left open would freeze them.
    handle?.addEventListener("pointercancel", onMouseUp)
    handle?.addEventListener("lostpointercapture", onMouseUp)
    window.addEventListener("blur", onMouseUp)
  }

  // The handle holds the pointer until the button comes up, so hover stays on it rather than following the pointer
  // across the panels it resizes, each crossing restyling their contents.
  const handlePointerDown = (
    e: PointerEvent & {
      currentTarget: HTMLDivElement
    },
  ) => {
    if (e.pointerType === "mouse" && e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
  }
  return (
    <div
      {...rest}
      data-component="resize-handle"
      data-direction={direction}
      data-edge={edge ?? (direction === "vertical" ? "start" : "end")}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
      onPointerDown={handlePointerDown}
      onMouseDown={handleMouseDown}
    />
  )
}
