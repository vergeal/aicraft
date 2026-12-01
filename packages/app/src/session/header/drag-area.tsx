/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { useElementCallback } from "@aicraft/ui/react"
import type { Platform } from "@/runtime/platform/platform"

// Narrower gaps leave nothing worth grabbing between the title and the actions.
const minWidth = 24

/** Whether this window hides its native titlebar and moves from app-drawn drag regions. */
export function windowDragEnabled(platform: Platform) {
  return platform.platform === "desktop" && (platform.os === "macos" || platform.os === "windows")
}

/**
 * The gap each session pane published, keyed by the pane so a cached timeline can never answer for the visible one.
 *
 * The pane is the key because the gap is found from inside it; nothing outside this module needs to know either node.
 */
const lanes = new WeakMap<HTMLElement, { gap?: HTMLElement | undefined; listeners: Set<() => void> }>()

function lane(pane: HTMLElement) {
  const known = lanes.get(pane)
  if (known) return known
  const created: { gap?: HTMLElement | undefined; listeners: Set<() => void> } = { listeners: new Set<() => void>() }
  lanes.set(pane, created)
  return created
}

/**
 * Publishes the gap to the pane's drag area and returns the cleanup that withdraws it.
 *
 * The element is deliberately not state. Held in `useState` behind `ref={setGap}`, React called that ref with `null`
 * while it was committing a deletion, so the write landed inside the commit that had just removed the element: React
 * treated it as a nested update and re-rendered the tree synchronously, and that render removed the element again.
 * Fifty laps of that is `Maximum update depth exceeded`, the error whose stack pointed at `safelyDetachRef` under
 * `commitDeletionEffectsOnFiber`. A DOM node observed from outside React is a ref, and telling the observer is a
 * microtask — never a render.
 */
function publish(pane: HTMLElement, element: HTMLElement) {
  const entry = lane(pane)
  entry.gap = element
  queueMicrotask(() => entry.listeners.forEach((listener) => listener()))
  return () => {
    entry.gap = undefined
    queueMicrotask(() => entry.listeners.forEach((listener) => listener()))
  }
}

/** Fills the session header between the title and the actions; the pane's drag area borrows it. */
export function SessionHeaderGap() {
  const attach = useElementCallback<HTMLDivElement>((element) => {
    const pane = element.closest<HTMLElement>('[data-slot="session-chat-panel"]')
    if (!pane) return
    return publish(pane, element)
  })
  return <div ref={attach} data-slot="session-header-gap" aria-hidden="true" className="flex-1 self-stretch" />
}

type Box = {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Moves the window from the session header's empty gap, as the hidden titlebar's row would. The area is pinned to the
 * pane over the gap rather than placed in the header: the header sticks inside the timeline's scroller, and Chromium
 * only recomputes drag regions on layout, so a region inside it would stay behind on scroll.
 *
 * The element is always rendered and shows nothing until there is a gap to cover. Rendering it conditionally would
 * leave the effect without the node it uses to find its own pane, since the effect runs once for the mount.
 */
export function SessionHeaderDrag() {
  const [rect, setRect] = useState<Box | undefined>(undefined)
  const area = useRef<HTMLDivElement | null>(null)

  // Rename, truncation, readout updates and pane resizes all resize the gap; nothing here runs while the timeline scrolls.
  useEffect(() => {
    const pane = area.current?.closest<HTMLElement>('[data-slot="session-chat-panel"]')
    if (!pane) return
    const entry = lane(pane)
    const sizes = new ResizeObserver(() => measure())
    let gap: HTMLElement | undefined
    let row: HTMLElement | undefined

    const measure = () => {
      const next = gap && row ? measureBox(gap, row, pane) : undefined
      // The observers below watch the pane, the gap and every section of the row, so a fresh object carrying the same
      // numbers would re-render this area, change the layout it had just measured, and report again.
      setRect((current) =>
        current === undefined || next === undefined
          ? current === next
            ? current
            : next
          : current.x === next.x &&
              current.y === next.y &&
              current.width === next.width &&
              current.height === next.height
            ? current
            : next,
      )
    }

    const bind = () => {
      const published = entry.gap
      if (published === gap) return
      gap = published
      row = gap?.closest<HTMLElement>(".session-header-layout") ?? undefined
      sizes.disconnect()
      if (!gap || !row) return measure()
      sizes.observe(pane)
      sizes.observe(gap)
      // The row's sections catch moves that keep the gap's size, such as the breadcrumb and the actions trading width.
      for (const section of row.children) sizes.observe(section)
      measure()
    }

    entry.listeners.add(bind)
    bind()
    return () => {
      entry.listeners.delete(bind)
      sizes.disconnect()
    }
  }, [])

  return (
    <div
      ref={area}
      data-slot="session-header-drag"
      aria-hidden="true"
      className="absolute"
      style={
        rect
          ? {
              left: `${rect.x}px`,
              top: `${rect.y}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
            }
          : { display: "none" }
      }
      data-tauri-drag-region
    />
  )
}

/** The gap spans the row's width between the title and the actions; the area takes the row's full height. */
function measureBox(gap: HTMLElement, row: HTMLElement, pane: HTMLElement) {
  const box = gap.getBoundingClientRect()
  if (box.width < minWidth) return undefined
  const bounds = row.getBoundingClientRect()
  const origin = pane.getBoundingClientRect()
  return {
    x: box.left - origin.left,
    y: bounds.top - origin.top,
    width: box.width,
    height: bounds.height,
  }
}
