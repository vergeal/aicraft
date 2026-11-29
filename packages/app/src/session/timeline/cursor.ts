/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import type { SessionMessageUser } from "@aicraft/client/promise"
import { messageIdFromHash } from "../message-id-from-hash"
import {
  CLEAR_CURSOR_EVENT,
  createTimelineCursorState,
  DISPOSED_CURSOR_EVENT,
  LATEST_ADVANCED_EVENT,
  latestPromptAdvanced,
  pendingCursorMessageID,
  SESSION_CHANGED_EVENT,
  transitionTimelineCursor,
  type TimelineCursorEffect,
  type TimelineCursorEvent,
} from "./cursor-machine"

/** The active prompt, the route's `#message-<id>` target, and the scroll that brings either into view. */
export function useTimelineCursor(input: {
  sessionKey: string
  sessionID: string | undefined
  ready: boolean
  following: boolean
  visibleUserMessages: SessionMessageUser[]
  scroller: () => HTMLDivElement | undefined
  anchor: (id: string) => string
  revealMessage: (id: string) => void
  detach: () => void
  toEnd: () => void
  /** Whether history can page toward a pending target now. */
  historySeekable: () => boolean
  seekHistory: () => void
}) {
  const location = useLocation()
  const revealTarget = (location.state as { reveal?: string } | null)?.reveal
  const navigate = useNavigate()
  const cursor = useRef(createTimelineCursorState())
  const [, bump] = useState(0)
  const seekFrame = useRef<number | undefined>(undefined)
  const applyFrame = useRef<{ id: number; initial: boolean } | undefined>(undefined)

  // Effects read the newest inputs and the navigate function through refs, so the effect dependency lists stay the
  // values that actually drive them (a session change, a hash change) instead of every render's new closures.
  const latest = useRef({ input, location, navigate })
  latest.current = { input, location, navigate }

  function dispatch(event: TimelineCursorEvent) {
    const current = cursor.current
    const next = transitionTimelineCursor(current, event)
    if (next.state !== current) {
      cursor.current = next.state
      bump((count) => count + 1)
    }
    next.effects.forEach(run)
  }
  function run(effect: TimelineCursorEffect) {
    const { input, location, navigate } = latest.current
    if (effect.type === "follow.detach") return input.detach()
    if (effect.type === "follow.end") return input.toEnd()
    if (effect.type === "hash.set") {
      const hash = `#${input.anchor(effect.messageID)}`
      if (location.hash !== hash)
        navigate(location.pathname + location.search + hash, {
          replace: true,
        })
      return
    }
    if (effect.type === "hash.clear") {
      if (location.hash)
        navigate(location.pathname + location.search, {
          replace: true,
        })
      return
    }
    if (effect.type === "anchor.scroll") {
      const target = document.getElementById(effect.id)
      if (!target) return input.toEnd()
      input.detach()
      scrollToElement(target, "auto")
      return
    }
    cancelSeek()
    if (effect.type === "seek.cancel") return
    if (effect.type === "seek.start") return dispatch(probe(effect, effect.behavior === "smooth"))
    seekFrame.current = requestAnimationFrame(() => {
      seekFrame.current = undefined
      dispatch(probe(effect, false))
    })
  }

  // A mounted prompt is close enough to glide to; any other is first brought in by the virtualizer.
  function probe(
    effect: {
      attempt: number
      messageID: string
      behavior: ScrollBehavior
    },
    glide: boolean,
  ): TimelineCursorEvent {
    const { input } = latest.current
    const mounted = glide ? document.getElementById(input.anchor(effect.messageID)) : null
    if (!mounted) input.revealMessage(effect.messageID)
    const element = mounted ?? document.getElementById(input.anchor(effect.messageID))
    if (!element || !scrollToElement(element, effect.behavior))
      return {
        type: "seek.missing",
        attempt: effect.attempt,
      }
    return {
      type: "seek.landed",
      attempt: effect.attempt,
    }
  }
  function scrollToElement(element: HTMLElement, behavior: ScrollBehavior) {
    const root = latest.current.input.scroller()
    if (!root) return false
    const sticky = root.querySelector("[data-session-title]")
    const inset = sticky instanceof HTMLElement ? sticky.offsetHeight : 0
    const top = element.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - inset
    root.scrollTo({
      top: Math.max(0, top),
      behavior,
    })
    return true
  }
  function cancelSeek() {
    if (seekFrame.current !== undefined) cancelAnimationFrame(seekFrame.current)
    seekFrame.current = undefined
  }

  // Applies the hash a frame later, once the virtualizer has registered its navigation. A session switch that also
  // changes the hash stays an initial apply.
  function scheduleApply(initial: boolean) {
    const merged = initial || (applyFrame.current?.initial ?? false)
    if (applyFrame.current) cancelAnimationFrame(applyFrame.current.id)
    applyFrame.current = {
      initial: merged,
      id: requestAnimationFrame(() => {
        applyFrame.current = undefined
        const { location } = latest.current
        const hash = location.hash.slice(1)
        dispatch({
          type: "hash.applied",
          hash,
          messageID: messageIdFromHash(hash),
          initial: merged,
          reveal: !!revealTarget,
        })
      }),
    }
  }

  // Runs first on a session switch, so nothing below sees the previous session's cursor.
  useEffect(() => {
    dispatch(SESSION_CHANGED_EVENT)
  }, [input.sessionKey])

  const readyKey = input.sessionID && input.ready ? input.sessionKey : undefined
  useEffect(() => {
    if (readyKey) scheduleApply(true)
  }, [readyKey])

  useEffect(() => {
    if (input.sessionID && input.ready) scheduleApply(false)
  }, [location.hash])

  // A pending target is either already in the transcript or still paging toward it.
  useEffect(() => {
    const id = pendingCursorMessageID(cursor.current)
    if (!id || !input.sessionID || !input.ready) return
    if (input.visibleUserMessages.some((message) => message.id === id))
      return dispatch({
        type: "target.loaded",
        messageID: id,
      })
    if (latest.current.input.historySeekable()) latest.current.input.seekHistory()
  }, [input.sessionID, input.ready, input.visibleUserMessages])

  const latestMessageID = input.visibleUserMessages.at(-1)?.id
  const previousLatest = useRef<readonly [string, string | undefined] | undefined>(undefined)
  useEffect(() => {
    const next = [input.sessionKey, latestMessageID] as const
    const previous = previousLatest.current
    previousLatest.current = next
    if (previous && latestPromptAdvanced(previous, next)) dispatch(LATEST_ADVANCED_EVENT)
  }, [input.sessionKey, latestMessageID])

  useEffect(() => {
    if (input.following) dispatch(CLEAR_CURSOR_EVENT)
  }, [input.following])

  useEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual"
  }, [])

  useEffect(
    () => () => {
      if (applyFrame.current) cancelAnimationFrame(applyFrame.current.id)
      dispatch(DISPOSED_CURSOR_EVENT)
    },
    [],
  )
  return {
    // A getter: handlers read the cursor right after dispatching, before React re-renders.
    get state() {
      return cursor.current
    },
    dispatch,
  }
}
