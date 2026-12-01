/** @jsxImportSource react */
import { clsx } from "clsx"
import { BrandMark } from "@aicraft/ui/brand-mark"
import type { Platform } from "@aicraft/app/desktop"
import { useEffect, useRef } from "react"
import "./splash.css"

export type LoadingSplashProps = {
  deep: boolean
  firstLaunch: boolean
  platform: Platform
  /** The first-launch wordmark waits for a visible, focused window before it draws. */
  drawingPaused: boolean
  onDrawStart: () => void
  onDrawEnd: () => void
}

/**
 * The splash the window shows until the app is ready.
 *
 * The draw gate is an input, not a mount-time fact: it turns false once the window is visible and focused, and the
 * wordmark animation only starts then. Subscribing on mount alone — which is what the empty dependency list did —
 * captured the pause state of the first render, so a window that was hidden at boot never started its animation and
 * the splash never reported `drawing.ended`, leaving the reveal gate shut.
 */
export function LoadingSplash(props: LoadingSplashProps) {
  // The callbacks are read from refs so the listeners below stay attached for the window's life instead of being
  // rebound whenever a parent re-renders and hands over new arrow functions.
  const startRef = useRef(props.onDrawStart)
  const endRef = useRef(props.onDrawEnd)
  startRef.current = props.onDrawStart
  endRef.current = props.onDrawEnd
  const paused = props.drawingPaused

  useEffect(() => {
    if (!paused) return
    // A window that is already visible and focused when this effect attaches draws at once.
    if (document.visibilityState === "visible" && document.hasFocus()) {
      startRef.current()
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) endRef.current()
      return
    }
    // Otherwise the first moment it becomes both visible and focused starts the animation, once.
    let done = false
    const start = () => {
      if (done || document.visibilityState !== "visible" || !document.hasFocus()) return
      done = true
      startRef.current()
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) endRef.current()
    }
    window.addEventListener("focus", start)
    document.addEventListener("visibilitychange", start)
    return () => {
      window.removeEventListener("focus", start)
      document.removeEventListener("visibilitychange", start)
    }
  }, [paused])

  const titlebarHeight = () => {
    const zoom = props.platform.webviewZoom?.() ?? 1
    if (props.platform.os === "macos") return `max(36px, ${36 / zoom}px)`
    if (props.platform.os === "windows")
      return `max(36px, env(titlebar-area-height, ${48 / Math.min(Math.max(zoom, 0.25), 1)}px))`
    return "36px"
  }

  const end = () => endRef.current()

  return props.firstLaunch ? (
    <div
      data-component="first-launch-splash"
      data-drawing={paused ? "pending" : "running"}
      aria-hidden="true"
      className="h-dvh w-screen bg-v2-background-bg-base"
      style={{
        // Match the default session's titlebar and panel insets, so the app underneath does not move when this lifts.
        paddingBlockStart: `calc(${titlebarHeight()} + ${props.platform.os === "windows" ? 1 : 8}px)`,
        paddingBlockEnd: "8px",
        paddingInline: "32px",
      }}
      onAnimationEnd={(event) => {
        if (event.animationName === "first-launch-logo-in") end()
      }}
    >
      {/*
          Centered in the content area rather than parked at a fraction of the window height. The old
          `top-[25.375%]` followed the wordmark line of a 1280x800 window, and the sheet now opens maximized: on a
          tall display that put the mark well above the middle, which reads as a layout bug rather than a design
          choice, and a waiting mark has nothing to align with yet.
         */}
      <div className="flex size-full items-center justify-center">
        <div className="w-full max-w-[720px]" data-slot="first-launch-logo">
          <BrandMark className="mx-auto w-[160px]" />
        </div>
      </div>
    </div>
  ) : (
    <div
      data-component="startup-splash"
      className={clsx("h-dvh w-screen flex flex-col items-center justify-center", {
        "bg-v2-background-bg-deep": props.deep,
        "bg-v2-background-bg-base": !props.deep,
      })}
    >
      <BrandMark className="w-[128px]" />
    </div>
  )
}
