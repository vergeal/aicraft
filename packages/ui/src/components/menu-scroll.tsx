/** @jsxImportSource react */
import { ComponentProps, JSX, useEffect } from "react"
import { createStore, mutate, snapshot } from "@aicraft/ui/state"
/**
 * A scroll container for menus, popovers and dialog lists. It hides the native scrollbar and draws the shared thumb
 * over the content, so rows keep equal start and end padding whether or not the list overflows. Touch devices and
 * high-contrast modes keep the native scrollbar.
 */
export function MenuScroll({
  className,
  children,
  viewportClass,
  viewportRef,
  onScroll,
  ...rest
}: Omit<ComponentProps<"div">, "ref" | "onScroll" | "onFocusIn"> & {
  viewportClass?: string
  viewportRef?: (element: HTMLDivElement) => void
  onScroll?: JSX.EventHandler<HTMLDivElement, Event>
}) {
  const store = createStore({
    size: 0,
    start: 4,
    overflow: false,
    scrolling: false,
  })
  let viewport!: HTMLDivElement
  let content!: HTMLDivElement
  let idle: ReturnType<typeof setTimeout> | undefined
  const measure = () => {
    const track = Math.max(0, viewport.clientHeight - 8)
    const size = Math.min(track, Math.max(24, (viewport.clientHeight / Math.max(1, viewport.scrollHeight)) * track))
    const max = viewport.scrollHeight - viewport.clientHeight
    setState({
      size,
      start: 4 + (max > 0 ? (viewport.scrollTop / max) * (track - size) : 0),
      overflow: max > 0,
    })
    if (max <= 0) mutate(store, (d) => { d.grab = undefined })
  }
  useEffect(() => useResizeObserver([viewport, content], measure), [])
  useEffect(() => {
    return () => clearTimeout(idle)
  }, [])
  return (
    <div
      data-component="menu-scroll"
      data-scrolling={snapshot(store).scrolling ? "" : undefined}
      data-dragging={snapshot(store).grab !== undefined ? "" : undefined}
      className={className}
    >
      <div
        data-slot="menu-scroll-viewport"
        {...rest}
        ref={(element) => {
          viewport = element
          viewportRef?.(element)
        }}
        data-scrollable
        className={viewportClass}
        onScroll={(event) => {
          measure()
          // Keyboard navigation scrolls without hovering, so the thumb also shows while the list scrolls.
          mutate(store, (d) => { d.scrolling = true })
          clearTimeout(idle)
          idle = setTimeout(() => mutate(store, (d) => { d.scrolling = false }), 800)
          onScroll?.(event)
        }}
        // Kobalte menus focus items without scrolling and scroll their own content, which no longer overflows here.
        onFocusIn={(event) => {
          if (event.target !== viewport)
            event.target.scrollIntoView({
              block: "nearest",
              inline: "nearest",
            })
        }}
      >
        <div ref={(el) => { if (el) content = el }} data-slot="menu-scroll-content">
          {children}
        </div>
      </div>
      {snapshot(store).overflow && (
        <div
          data-slot="menu-scroll-thumb"
          aria-hidden="true"
          style={{
            height: `${snapshot(store).size}px`,
            transform: `translateY(${snapshot(store).start}px)`,
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.preventDefault()
            event.stopPropagation()
            mutate(store, (d) => { d.grab = event.clientY - event.currentTarget.getBoundingClientRect().top })
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            if (snapshot(store).grab === undefined) return
            const travel = viewport.clientHeight - 8 - snapshot(store).size
            if (travel <= 0) return
            viewport.scrollTop =
              ((event.clientY - viewport.getBoundingClientRect().top - 4 - snapshot(store).grab) / travel) *
              (viewport.scrollHeight - viewport.clientHeight)
          }}
          onPointerUp={(event) => {
            if (snapshot(store).grab === undefined) return
            event.currentTarget.releasePointerCapture(event.pointerId)
          }}
          onLostPointerCapture={() => setState("grab", undefined)}
        />
      )}
    </div>
  )
}
