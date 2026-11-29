/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"

/**
 * Keeps an element mounted while its CSS exit animation runs.
 *
 * The returned reads are accessors because every call site branches on them
 * during render (`presence.present() && …`), which is one read of a value this
 * hook owns, not a second source of state.
 *
 * Reduced motion needs no special case: when the styles drop the animation, the
 * computed name is "none" and the element hides at once.
 */
export function createPresence(props: { show: boolean; element: HTMLElement | null }) {
  const styles = props.element ? getComputedStyle(props.element) : undefined
  const animationName = styles?.animationName ?? "none"
  const [state, setState] = useState<"present" | "hiding" | "hidden">(props.show ? "present" : "hidden")
  const previousShow = useRef(props.show)

  // The last animation the element started. A different name when hiding means
  // an exit animation is running.
  const started = useRef("none")

  useEffect(() => {
    const show = props.show
    if (previousShow.current === show) return
    previousShow.current = show
    if (show) {
      // Forget the previous exit animation so the next hide runs it again.
      started.current = "none"
      setState("present")
      return
    }
    const current = animationName
    if (current === "none" || styles?.display === "none") {
      setState("hidden")
      return
    }
    setState(started.current === current ? "hidden" : "hiding")
  }, [props.show, animationName, styles])

  useEffect(() => {
    const element = props.element
    if (!element) return
    const start = (event: AnimationEvent) => {
      if (event.target === element) started.current = animationName
    }
    const end = (event: AnimationEvent) => {
      if (event.target !== element) return
      if (!animationName.includes(event.animationName)) return
      setState((current) => (current === "hiding" ? "hidden" : current))
    }
    element.addEventListener("animationstart", start)
    element.addEventListener("animationcancel", end)
    element.addEventListener("animationend", end)
    return () => {
      element.removeEventListener("animationstart", start)
      element.removeEventListener("animationcancel", end)
      element.removeEventListener("animationend", end)
    }
  }, [props.element, animationName])

  return {
    present: () => state !== "hidden",
    state: () => state,
  }
}
