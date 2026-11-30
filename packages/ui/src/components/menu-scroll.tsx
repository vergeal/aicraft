/** @jsxImportSource react */
import { ComponentProps, PointerEvent, UIEvent, useEffect, useRef, useState } from "react"
import "./menu-scroll.css"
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
  onScroll?: (event: UIEvent<HTMLDivElement>) => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [size, setSize] = useState(0)
  const [start, setStart] = useState(4)
  const [overflow, setOverflow] = useState(false)
  const [scrolling, setScrolling] = useState(false)
  const [grab, setGrab] = useState<number>()
  const measure = () => {
    const element = viewport.current
    if (!element) return
    const track = Math.max(0, element.clientHeight - 8)
    const next = Math.min(track, Math.max(24, (element.clientHeight / Math.max(1, element.scrollHeight)) * track))
    const max = element.scrollHeight - element.clientHeight
    setSize(next)
    setStart(4 + (max > 0 ? (element.scrollTop / max) * (track - next) : 0))
    setOverflow(max > 0)
    if (max <= 0) setGrab(undefined)
  }
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    if (content.current) observer.observe(content.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    return () => clearTimeout(idle.current)
  }, [])
  const moveThumb = (event: PointerEvent<HTMLDivElement>) => {
    const element = viewport.current
    if (grab === undefined || !element) return
    const travel = element.clientHeight - 8 - size
    if (travel <= 0) return
    element.scrollTop =
      ((event.clientY - element.getBoundingClientRect().top - 4 - grab) / travel) *
      (element.scrollHeight - element.clientHeight)
  }
  return (
    <div
      data-component="menu-scroll"
      data-scrolling={scrolling ? "" : undefined}
      data-dragging={grab !== undefined ? "" : undefined}
      className={className}
    >
      <div
        data-slot="menu-scroll-viewport"
        {...rest}
        ref={(element) => {
          viewport.current = element
          if (element) viewportRef?.(element)
        }}
        data-scrollable
        className={viewportClass}
        onScroll={(event) => {
          measure()
          // Keyboard navigation scrolls without hovering, so the thumb also shows while the list scrolls.
          setScrolling(true)
          clearTimeout(idle.current)
          idle.current = setTimeout(() => setScrolling(false), 800)
          onScroll?.(event)
        }}
        // Radix focuses items with `scrollIntoView`, but a menu that is itself the scroll container needs the row
        // scrolled here, where the viewport, not the content, owns the scroll position.
        onFocus={(event) => {
          if (event.target !== viewport.current)
            (event.target as HTMLElement).scrollIntoView({
              block: "nearest",
              inline: "nearest",
            })
        }}
      >
        <div ref={content} data-slot="menu-scroll-content">
          {children}
        </div>
      </div>
      {overflow && (
        <div
          data-slot="menu-scroll-thumb"
          aria-hidden="true"
          style={{
            height: `${size}px`,
            transform: `translateY(${start}px)`,
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.preventDefault()
            event.stopPropagation()
            setGrab(event.clientY - event.currentTarget.getBoundingClientRect().top)
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={moveThumb}
          onPointerUp={(event) => {
            if (grab === undefined) return
            event.currentTarget.releasePointerCapture(event.pointerId)
          }}
          onLostPointerCapture={() => setGrab(undefined)}
        />
      )}
    </div>
  )
}
