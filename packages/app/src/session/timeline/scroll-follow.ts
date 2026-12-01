/** @jsxImportSource react */
import { useRef } from "react"
import type { TimelineFollow } from "./follow"
import { MIN_OVERFLOW } from "./machine"

/**
 * Feeds the follow machine with the reader's own input and the viewport's geometry.
 *
 * Geometry alone cannot tell the reader's upward scroll from a height compensation, so the pointer, touch and
 * wheel gestures are recorded alongside it; the machine decides which one is the reader moving the view. The
 * previous scroll range is kept here because a browser scroll event reports the current one only.
 */
export function useFollowGestures(follow: TimelineFollow) {
  const geometry = useRef({ top: 0, max: 0 })
  const touchY = useRef<number | undefined>(undefined)

  const overflow = (element: HTMLElement) => element.scrollHeight - element.clientHeight > MIN_OVERFLOW

  return {
    onScroll: (element: HTMLElement) => {
      const max = element.scrollHeight - element.clientHeight
      const previous = geometry.current
      const top = element.scrollTop
      geometry.current = { top, max }
      follow.dispatch({
        type: "scroll",
        scrollTop: top,
        previousTop: previous.top,
        maxScroll: max,
        previousMaxScroll: previous.max,
      })
    },
    onWheel: (element: HTMLElement, deltaY: number) =>
      follow.dispatch({
        type: "scroll.intent",
        upward: deltaY < 0,
        overflow: overflow(element),
      }),
    onPointerDown: () => follow.dispatch({ type: "pointer.down" }),
    onPointerUp: () => follow.dispatch({ type: "pointer.up" }),
    onTouchStart: (element: HTMLElement, target: EventTarget | null, y: number) => {
      touchY.current = y
      const nested = target instanceof Element ? target.closest("[data-scrollable]") : null
      follow.dispatch({ type: "touch.start", nested: !!nested && nested !== element })
    },
    onTouchMove: (element: HTMLElement, y: number) => {
      const last = touchY.current
      touchY.current = y
      // The finger moving down the screen reveals earlier messages.
      if (last === undefined || y <= last || !overflow(element)) return
      follow.dispatch({ type: "touch.drag", overflow: true })
    },
    onTouchEnd: () => {
      touchY.current = undefined
      follow.dispatch({ type: "touch.end", scrolling: true })
    },
  }
}
