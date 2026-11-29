/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from "react"
import { useEventListener, useResizeObserver } from "../react"
export interface AutoScrollOptions {
  working: boolean
  onUserInteracted?: () => void
  overflowAnchor?: "none" | "auto" | "dynamic"
  bottomThreshold?: number
}
/**
 * Keeps a scroll container pinned to its bottom while content grows.
 *
 * The elements are plain refs: nothing renders them, so they are not state
 * (architecture rule 3). `userScrolled` is returned as a value and every call
 * site re-renders from it, so it is a `useState` — the only field a render reads.
 *
 * Returned in the shape a component spreads onto its elements:
 * `ref={autoScroll.scrollRef}` on the scroller and `ref={autoScroll.contentRef}`
 * on the growing content.
 */
export function createAutoScroll(options: AutoScrollOptions) {
  const threshold = options.bottomThreshold ?? 10
  const scrollRef = useRef<HTMLElement | null>(null)
  const contentRef = useRef<HTMLElement | null>(null)
  const [userScrolled, setUserScrolled] = useState(false)
  const settling = useRef(false)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const autoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const auto = useRef<{ top: number; time: number } | undefined>(undefined)
  const active = options.working || settling.current
  const distanceFromBottom = (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop
  const canScroll = (el: HTMLElement) => el.scrollHeight - el.clientHeight > 1

  // Browsers can dispatch scroll events asynchronously. If new content arrives between calling `scrollTo()` and the
  // subsequent `scroll` event firing, the handler can see a non-zero `distanceFromBottom` and wrongly assume the user
  // scrolled.
  const markAuto = (el: HTMLElement) => {
    auto.current = {
      top: Math.max(0, el.scrollHeight - el.clientHeight),
      time: Date.now(),
    }
    if (autoTimer.current) clearTimeout(autoTimer.current)
    autoTimer.current = setTimeout(() => {
      auto.current = undefined
      autoTimer.current = undefined
    }, 1500)
  }
  const isAuto = (el: HTMLElement) => {
    const current = auto.current
    if (!current) return false
    if (Date.now() - current.time > 1500) {
      auto.current = undefined
      return false
    }
    return Math.abs(el.scrollTop - current.top) < 2
  }
  const scrollToBottomNow = (behavior: ScrollBehavior) => {
    const el = scrollRef.current
    if (!el) return
    markAuto(el)
    if (behavior === "smooth") {
      el.scrollTo({ top: el.scrollHeight, behavior })
      return
    }

    // `scrollTop` assignment bypasses any CSS `scroll-behavior: smooth`.
    el.scrollTop = el.scrollHeight
  }
  const scrollToBottom = (force: boolean) => {
    if (!force && !active) return
    if (force && userScrolled) setUserScrolled(false)
    const el = scrollRef.current
    if (!el) return
    if (!force && userScrolled) return
    if (distanceFromBottom(el) < 2) {
      markAuto(el)
      return
    }

    // For auto-following content we prefer immediate updates to avoid visible "catch up" animations while content is
    // still settling.
    scrollToBottomNow("auto")
  }
  const stop = () => {
    const el = scrollRef.current
    if (!el) return
    if (!canScroll(el)) {
      if (userScrolled) setUserScrolled(false)
      return
    }
    if (userScrolled) return
    setUserScrolled(true)
    options.onUserInteracted?.()
  }
  const handleWheel = useCallback((event: Event) => {
    const wheel = event as WheelEvent
    if (wheel.deltaY >= 0) return
    // If the user is scrolling within a nested scrollable region (tool output, code block, etc), don't treat it as
    // leaving the "follow bottom" mode. Those regions opt in via `data-scrollable`.
    const el = scrollRef.current
    const target = wheel.target instanceof Element ? wheel.target : undefined
    const nested = target?.closest("[data-scrollable]")
    if (el && nested && nested !== el) return
    stop()
  }, [])
  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    if (!canScroll(el)) {
      if (userScrolled) setUserScrolled(false)
      return
    }
    if (distanceFromBottom(el) < threshold) {
      if (userScrolled) setUserScrolled(false)
      return
    }

    // Ignore scroll events triggered by our own scrollToBottom calls.
    if (!userScrolled && isAuto(el)) {
      scrollToBottom(false)
      return
    }
    stop()
  }
  const handleInteraction = () => {
    if (!active) return
    const selection = window.getSelection()
    if (selection && selection.toString().length > 0) stop()
  }
  const updateOverflowAnchor = (el: HTMLElement) => {
    const mode = options.overflowAnchor ?? "dynamic"
    if (mode === "none") {
      el.style.overflowAnchor = "none"
      return
    }
    if (mode === "auto") {
      el.style.overflowAnchor = "auto"
      return
    }
    el.style.overflowAnchor = userScrolled ? "auto" : "none"
  }
  useResizeObserver(
    () => [contentRef.current],
    () => {
      const el = scrollRef.current
      if (el && !canScroll(el)) {
        if (userScrolled) setUserScrolled(false)
        return
      }
      if (!active) return
      if (userScrolled) return
      // ResizeObserver fires after layout, before paint. Keep the bottom locked in the same frame to avoid visible
      // "jump up then catch up" artifacts while streaming content.
      scrollToBottom(false)
    },
    contentRef.current,
  )
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const root = el.closest("main")
    if (!root) return
    let connected = el.isConnected
    const contains = (node: Node) => node === el || (node instanceof Element && node.contains(el))
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if ([...record.removedNodes].some(contains)) connected = false
        if (!record.addedNodes.length || ![...record.addedNodes].some(contains)) continue
        const reattached = !connected
        connected = true
        if (reattached) scrollToBottom(false)
      }
    })
    observer.observe(root, { childList: true })
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    settling.current = false
    if (settleTimer.current) clearTimeout(settleTimer.current)
    settleTimer.current = undefined
    if (options.working) {
      if (!userScrolled) scrollToBottom(true)
      return
    }
    settling.current = true
    settleTimer.current = setTimeout(() => {
      settling.current = false
    }, 300)
  }, [options.working])
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    updateOverflowAnchor(el)
  }, [userScrolled])
  useEventListener(scrollRef.current, "wheel", handleWheel, { passive: true })
  useEffect(() => {
    return () => {
      if (settleTimer.current) clearTimeout(settleTimer.current)
      if (autoTimer.current) clearTimeout(autoTimer.current)
    }
  }, [])
  return {
    handleScroll,
    handleInteraction,
    pause: stop,
    resume: () => {
      if (userScrolled) setUserScrolled(false)
      scrollToBottom(true)
    },
    scrollToBottom: () => scrollToBottom(false),
    forceScrollToBottom: () => scrollToBottom(true),
    userScrolled,
    /** `ref` of the scrolling element. */
    scrollRef: (el: HTMLElement | null) => {
      scrollRef.current = el
    },
    /** `ref` of the growing content. */
    contentRef: (el: HTMLElement | null) => {
      contentRef.current = el
    },
  }
}
