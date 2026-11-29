import { ComponentProps, KeyboardEvent, PointerEvent, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
/** @jsxImportSource react */
import { useI18n } from "../context/i18n"
export type ScrollViewThumbVisibility = "hover" | "scroll"

export interface ScrollViewProps extends ComponentProps<"div"> {
  viewportRef?: (el: HTMLDivElement) => void
  orientation?: "vertical" | "horizontal" | "both"
  /**
   * `hover`: show while hovered or scrolling. `scroll`: show only while scrolling.
   *
   * In most cases, scrolling a container = hovering over it, so this change has no effect.
   * This is a special case to account for the home page scroll, where scrolling a container != hovering over it
   * */
  thumbVisibility?: ScrollViewThumbVisibility
  /** Mount the thumb into an external track. Scroll metrics still come from this ScrollView. */
  thumbContainer?: HTMLElement
  /** Element whose hover reveals the thumb. Defaults to the ScrollView root when unset. */
  thumbHoverTarget?: HTMLElement
  /** Reconcile native scroll geometry before keyboard or scrollbar navigation reads it. */
  onBeforeScroll?: () => void
  /** Offset/extent correction for a virtualized vertical scrollbar. */
  verticalScrollAdjustment?: number
}

export const scrollKey = (event: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return

  if (event.shiftKey && event.key !== " ") return

  switch (event.key) {
    case "PageDown":
      return "page-down"
    case "PageUp":
      return "page-up"
    case "Home":
      return "home"
    case "End":
      return "end"
    case "ArrowUp":
      return "up"
    case "ArrowDown":
      return "down"
    case " ":
      return event.shiftKey ? "page-up" : "page-down"
  }
}

export function canScrollKey(element: HTMLElement, key: NonNullable<ReturnType<typeof scrollKey>>) {
  const up = key === "up" || key === "page-up" || key === "home"

  return up ? element.scrollTop > 0 : element.scrollTop + element.clientHeight < element.scrollHeight
}

export function scrollKeyOwner(
  root: HTMLElement,
  target: EventTarget | null,
  key: NonNullable<ReturnType<typeof scrollKey>>,
) {
  const element = target instanceof Element ? target : undefined
  const owner = element?.closest<HTMLElement>("[data-scrollable]")

  if (!owner || owner === root) return root

  if (!root.contains(owner)) return owner

  return canScrollKey(owner, key) ? owner : root
}

export function isScrollKeyTarget(target: EventTarget | null, key: NonNullable<ReturnType<typeof scrollKey>>) {
  const element = target instanceof HTMLElement ? target : undefined

  if (!element) return true

  if (["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName) || element.isContentEditable) return false

  if ((key === "page-up" || key === "page-down") && element.closest('button, a[href], [role="button"]')) return false

  return true
}

export function scrollTopFromThumbPointer(input: {
  pointer: number
  viewportTop: number
  grabOffset: number
  clientHeight: number
  scrollHeight: number
  thumbHeight: number
  /** Viewport height used for max scroll. Defaults to `clientHeight` (track == viewport). */
  scrollClientHeight?: number
}) {
  return scrollOffsetFromThumbPointer({
    pointer: input.pointer,
    viewportStart: input.viewportTop,
    grabOffset: input.grabOffset,
    clientSize: input.clientHeight,
    scrollSize: input.scrollHeight,
    thumbSize: input.thumbHeight,
    scrollClientSize: input.scrollClientHeight,
  })
}

export function scrollOffsetFromThumbPointer(input: {
  pointer: number
  viewportStart: number
  grabOffset: number
  clientSize: number
  scrollSize: number
  thumbSize: number
  scrollClientSize?: number
  reverse?: boolean
}) {
  const padding = 8
  const maxThumbStart = input.clientSize - padding * 2 - input.thumbSize

  if (maxThumbStart <= 0) return 0

  const thumbStart = Math.max(
    0,
    Math.min(input.pointer - input.viewportStart - padding - input.grabOffset, maxThumbStart),
  )

  const progress = input.reverse ? 1 - thumbStart / maxThumbStart : thumbStart / maxThumbStart

  return progress * Math.max(0, input.scrollSize - (input.scrollClientSize ?? input.clientSize))
}

/**
 * A scroll container that draws its own thumb, for a thumb in an external track or one corrected for virtualized
 * rows. Everything else scrolls with a plain `overflow: auto` element, which `styles/scrollbar.css` already styles.
 */
export function ScrollView({
  className,
  children,
  viewportRef,
  orientation = "vertical",
  thumbVisibility = "hover",
  thumbContainer,
  thumbHoverTarget,
  onBeforeScroll,
  verticalScrollAdjustment,
  style,
  onScroll,
  onWheel,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  onPointerDown,
  onClick,
  onKeyDown,
  ...rest
}: ScrollViewProps) {
  const i18n = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const verticalThumb = useRef<HTMLDivElement>(null)
  const horizontalThumb = useRef<HTMLDivElement>(null)
  const [isHovered, setIsHovered] = useState(false)
  const [dragging, setDragging] = useState<"vertical" | "horizontal" | undefined>(undefined)
  const [isScrolling, setIsScrolling] = useState(false)
  const [verticalThumbSize, setVerticalThumbSize] = useState(0)
  const [verticalThumbStart, setVerticalThumbStart] = useState(0)
  const [showVerticalThumb, setShowVerticalThumb] = useState(false)
  const [horizontalThumbSize, setHorizontalThumbSize] = useState(0)
  const [horizontalThumbStart, setHorizontalThumbStart] = useState(0)
  const [showHorizontalThumb, setShowHorizontalThumb] = useState(false)
  const scrollIdleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const vertical = orientation === "vertical" || orientation === "both"
  const horizontal = orientation === "horizontal" || orientation === "both"
  const hoverRoot = !thumbHoverTarget && !thumbContainer
  const isDragging = dragging !== undefined
  const thumbVisible = isDragging || isScrolling || (thumbVisibility === "hover" && isHovered)

  const markScrolling = () => {
    setIsScrolling(true)
    if (scrollIdleTimer.current !== undefined) clearTimeout(scrollIdleTimer.current)
    scrollIdleTimer.current = setTimeout(() => setIsScrolling(false), 800)
  }

  useEffect(() => {
    return () => {
      if (scrollIdleTimer.current !== undefined) clearTimeout(scrollIdleTimer.current)
    }
  }, [])

  const updateThumb = () => {
    const element = viewport.current
    if (!element) return
    const trackPadding = 8
    const minThumbSize = 32

    if (vertical) {
      const adjustment = verticalScrollAdjustment ?? 0
      const scrollHeight = element.scrollHeight + adjustment
      const trackSize = Math.max(0, (thumbContainer?.clientHeight || element.clientHeight) - trackPadding * 2)

      const size = trackSize
        ? Math.min(trackSize, Math.max((element.clientHeight / scrollHeight) * trackSize, minThumbSize))
        : 0

      const maxScroll = scrollHeight - element.clientHeight
      const maxStart = trackSize - size
      setShowVerticalThumb(maxScroll > 0)
      setVerticalThumbSize(size)
      setVerticalThumbStart(
        trackPadding + (maxScroll > 0 ? ((element.scrollTop + adjustment) / maxScroll) * maxStart : 0),
      )
    } else {
      setShowVerticalThumb(false)
    }
    if (!horizontal) {
      setShowHorizontalThumb(false)
      return
    }
    const trackSize = Math.max(0, (thumbContainer?.clientWidth || element.clientWidth) - trackPadding * 2)

    const size = trackSize
      ? Math.min(trackSize, Math.max((element.clientWidth / element.scrollWidth) * trackSize, minThumbSize))
      : 0

    const maxScroll = element.scrollWidth - element.clientWidth
    const maxStart = trackSize - size
    const rtl = getComputedStyle(element).direction === "rtl"
    const offset = Math.max(0, Math.min(rtl ? -element.scrollLeft : element.scrollLeft, maxScroll))
    const start = maxScroll > 0 ? (offset / maxScroll) * maxStart : 0
    setShowHorizontalThumb(maxScroll > 0)
    setHorizontalThumbSize(size)
    setHorizontalThumbStart(trackPadding + (rtl ? maxStart - start : start))
  }

  // The observer reports every target once when it starts observing (including a thumb mount that appears later),
  // after layout. Measuring here as well would force a synchronous layout per ScrollView while the page is still
  // rendering.
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(() => updateThumb())
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    if (thumbContainer) observer.observe(thumbContainer)
    return () => observer.disconnect()
  }, [thumbContainer])

  // Inputs that change the thumb without resizing anything: re-measure on change, but leave the first measurement to
  // the observer.
  useEffect(() => {
    updateThumb()
  }, [verticalScrollAdjustment, vertical, horizontal, thumbContainer])

  useEffect(() => {
    const element = viewport.current
    if (!horizontal || !element) return
    const observer = new MutationObserver(updateThumb)
    observer.observe(element, {
      childList: true,
      subtree: true,
      characterData: true,
    })
    return () => observer.disconnect()
  }, [horizontal])

  useEffect(() => {
    if (!thumbHoverTarget) return
    const enter = () => setIsHovered(true)
    const leave = () => setIsHovered(false)
    thumbHoverTarget.addEventListener("pointerenter", enter)
    thumbHoverTarget.addEventListener("pointerleave", leave)
    return () => {
      thumbHoverTarget.removeEventListener("pointerenter", enter)
      thumbHoverTarget.removeEventListener("pointerleave", leave)
      setIsHovered(false)
    }
  }, [thumbHoverTarget])

  const prepareScroll = () => {
    onBeforeScroll?.()
    updateThumb()
  }

  const onThumbPointerDown = (axis: "vertical" | "horizontal", event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    prepareScroll()
    setDragging(axis)
    const element = viewport.current
    const thumb = axis === "vertical" ? verticalThumb.current : horizontalThumb.current
    if (!element || !thumb) return

    const grabOffset =
      axis === "vertical"
        ? event.clientY - thumb.getBoundingClientRect().top
        : event.clientX - thumb.getBoundingClientRect().left

    const track = thumbContainer ?? element

    thumb.setPointerCapture(event.pointerId)

    const onPointerMove = (move: globalThis.PointerEvent) => {
      prepareScroll()
      const isVertical = axis === "vertical"
      const rtl = !isVertical && getComputedStyle(element).direction === "rtl"

      const offset = scrollOffsetFromThumbPointer({
        pointer: isVertical ? move.clientY : move.clientX,
        viewportStart: isVertical ? track.getBoundingClientRect().top : track.getBoundingClientRect().left,
        grabOffset,
        clientSize: isVertical ? track.clientHeight : track.clientWidth,
        scrollClientSize: isVertical ? element.clientHeight : element.clientWidth,
        scrollSize: isVertical ? element.scrollHeight : element.scrollWidth,
        thumbSize: isVertical ? verticalThumbSize : horizontalThumbSize,
        reverse: rtl,
      })

      if (isVertical) {
        element.scrollTop = offset
        return
      }
      element.scrollLeft = rtl ? -offset : offset
    }

    const done = (up: globalThis.PointerEvent) => {
      setDragging(undefined)
      thumb.releasePointerCapture(up.pointerId)
      thumb.removeEventListener("pointermove", onPointerMove)
      thumb.removeEventListener("pointerup", done)
      thumb.removeEventListener("pointercancel", done)
    }

    thumb.addEventListener("pointermove", onPointerMove)
    thumb.addEventListener("pointerup", done)
    thumb.addEventListener("pointercancel", done)
  }

  // Keybinds implementation: the viewport has a tabindex so it can receive focus, and keyboard scrolling jumps
  // immediately, like the wheel, instead of animating.
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const element = viewport.current
    // If user is focused on an input inside the scroll view, don't hijack keys
    if (!element) return
    if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return
    const next = scrollKey(event)

    // Modified navigation (for example Ctrl+Home) stays native, but must read the same reconciled geometry as the
    // keys handled by this component.
    const intent =
      next ??
      scrollKey({
        key: event.key,
        shiftKey: event.key === " " && event.shiftKey,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
      })

    if (!intent) return
    if (!isScrollKeyTarget(event.target, intent)) return
    if (scrollKeyOwner(element, event.target, intent) !== element) return
    prepareScroll()
    if (!next) return
    const scrollAmount = element.clientHeight * 0.8
    const lineAmount = 40

    switch (next) {
      case "page-down":
        event.preventDefault()
        element.scrollBy({ top: scrollAmount })
        break
      case "page-up":
        event.preventDefault()
        element.scrollBy({ top: -scrollAmount })
        break
      case "home":
        event.preventDefault()
        element.scrollTo({ top: 0 })
        break
      case "end":
        event.preventDefault()
        element.scrollTo({ top: element.scrollHeight })
        break
      case "up":
        event.preventDefault()
        element.scrollBy({ top: -lineAmount })
        break
      case "down":
        event.preventDefault()
        element.scrollBy({ top: lineAmount })
        break
    }
  }

  const renderVerticalThumb = () => (
    <div
      ref={verticalThumb}
      onPointerDown={(event) => onThumbPointerDown("vertical", event)}
      className="scroll-view__thumb"
      data-orientation="vertical"
      data-visible={thumbVisible}
      data-dragging={dragging === "vertical"}
      style={{
        height: `${verticalThumbSize}px`,
        transform: `translateY(${verticalThumbStart}px)`,
        zIndex: 100,
      }}
    />
  )
  const renderHorizontalThumb = () => (
    <div
      ref={horizontalThumb}
      onPointerDown={(event) => onThumbPointerDown("horizontal", event)}
      className="scroll-view__thumb"
      data-orientation="horizontal"
      data-visible={thumbVisible}
      data-dragging={dragging === "horizontal"}
      style={{
        width: `${horizontalThumbSize}px`,
        transform: `translateX(${horizontalThumbStart}px)`,
        zIndex: 100,
      }}
    />
  )
  return (
    <div
      ref={rootRef}
      className={`scroll-view ${className || ""}`}
      data-orientation={orientation}
      style={style}
      onPointerEnter={() => {
        if (hoverRoot) setIsHovered(true)
      }}
      onPointerLeave={() => {
        if (hoverRoot) setIsHovered(false)
      }}
      {...rest}
    >
      {/* Viewport */}
      <div
        ref={(element) => {
          viewport.current = element
          if (element) viewportRef?.(element)
        }}
        className="scroll-view__viewport"
        data-scrollable
        onScroll={(event) => {
          updateThumb()
          markScrolling()
          onScroll?.(event)
        }}
        // Passive so the compositor never waits on the main thread to scroll; `onWheel` cannot cancel.
        onWheel={(event) => {
          markScrolling()
          onWheel?.(event)
        }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
        onPointerDown={onPointerDown}
        onClick={onClick}
        tabIndex={0}
        role="region"
        aria-label={i18n.t("ui.scrollView.ariaLabel")}
        onKeyDown={(event) => {
          handleKeyDown(event)
          onKeyDown?.(event)
        }}
      >
        {children}
      </div>

      {/* Thumb Overlay — optionally portaled into an external track */}
      {showVerticalThumb &&
        (thumbContainer ? createPortal(renderVerticalThumb(), thumbContainer) : renderVerticalThumb())}
      {showHorizontalThumb &&
        (thumbContainer ? createPortal(renderHorizontalThumb(), thumbContainer) : renderHorizontalThumb())}
    </div>
  )
}
