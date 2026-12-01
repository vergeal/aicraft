/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from "react"
import { useLocation } from "react-router"
import type { SessionMessageUser } from "@aicraft/client/promise"
import { frameLoop } from "@aicraft/ui/motion"
import { useResizeObserver } from "@aicraft/ui/react"
import type { SessionModel } from "../model"
import { useTimelineCursor } from "./cursor"
import {
  CLEAR_CURSOR_EVENT,
  cursorMessageID,
  freshCursorMessageID,
  hasFreshCursorOrSeek,
  SCROLL_MOVED_EVENT,
} from "./cursor-machine"
import { useTimelineFollow } from "./follow"
import {
  canRequestFillProbe,
  canRequestScrollPage,
  canSeekHistory,
  createTimelineHistoryState,
  DISPOSED_HISTORY_EVENT,
  FILL_REQUESTED_EVENT,
  HISTORY_LOAD_TIMEOUT_MS,
  HISTORY_RETRY_COOLDOWN_MS,
  HISTORY_SCROLL_THRESHOLD,
  SCROLL_TOP_EVENT,
  SEEK_REQUESTED_EVENT,
  transitionTimelineHistory,
  type TimelineHistoryEffect,
  type TimelineHistoryEvent,
} from "./history-machine"
import { useTimelineModel } from "./model"

/**
 * The active timeline's geometry, navigation and history paging, driven from the routed session.
 *
 * Two kinds of callback meet here. This hook installs its own (the scroll handlers) on the scroll view, so they
 * are plain function bodies that read refs. The timeline installs its own (jump to a message, scroll to the end,
 * page by a screen) back onto this hook, so those live in refs that survive a re-render of either side.
 *
 * `setScrollRef`, `setDockRef` and `setVisibleRef` are ref callbacks handed straight to the scroll view; their
 * identity is part of the contract. A rebuilt callback makes React detach and re-attach the viewport on every
 * render, and each attach re-runs the fill probe.
 */
export function useSessionTimelineInteraction(session: SessionModel) {
  const location = useLocation()
  const revealTarget = (location.state as { reveal?: string } | null)?.reveal
  const timeline = useTimelineModel({ session })

  const scrollerRef = useRef<HTMLDivElement | undefined>(undefined)
  const dockRef = useRef<HTMLDivElement | undefined>(undefined)
  const visibleRef = useRef<HTMLDivElement | undefined>(undefined)
  const [dock, setDock] = useState<HTMLDivElement | undefined>(undefined)
  const [inset, setInset] = useState(0)

  const follow = useTimelineFollow()
  const detach = () => {
    follow.dispatch({ type: "detach" })
  }

  // Installed by the timeline; read by the cursor and the composer, possibly from an earlier render.
  const revealMessageImpl = useRef<(id: string, partID?: string) => void>(() => {})
  const revealPartImpl = useRef<(target: string) => boolean>(() => false)
  const scrollToEndImpl = useRef<(behavior?: ScrollBehavior) => void>(() => {})
  const pageImpl = useRef<(direction: 1 | -1) => void>(() => {})

  // This hook's own handlers, refreshed every render so the deferred ones below reach the current values.
  const requestFillRef = useRef<() => void>(() => {})
  const dispatchHistoryRef = useRef<(event: TimelineHistoryEvent) => void>(() => {})

  // The history entry whose tool call was already revealed.
  const revealed = useRef<string | undefined>(undefined)

  const history = useRef(createTimelineHistoryState())
  const [, bumpHistory] = useState(0)
  const historyProbe = useRef<VoidFunction | undefined>(undefined)
  const historyLoad = useRef<
    | {
        controller: AbortController
        timer: ReturnType<typeof setTimeout>
      }
    | undefined
  >(undefined)
  const historyCooldown = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // Changes only when an older page lands or the transcript is replaced, not while a reply streams.
  const messages = timeline.messages
  const oldestMessage = messages[0]?.id
  const visibleUserMessages = timeline.visibleUserMessages

  const anchor = useCallback((id: string) => `message-${id}`, [])

  const setScrollRef = useCallback((element: HTMLDivElement | undefined) => {
    if (scrollerRef.current === element) return
    scrollerRef.current = element
    if (element) requestFillRef.current()
  }, [])

  const setDockRef = useCallback((element: HTMLDivElement | undefined) => {
    dockRef.current = element
    setDock((current) => (current === element ? current : element))
  }, [])

  const setVisibleRef = useCallback((element: HTMLDivElement | undefined) => {
    visibleRef.current = element
  }, [])

  // The prompt at the top of the view, or the last chosen one when no prompt header is mounted there.
  const promptInView = () => {
    const scroller = scrollerRef.current
    if (!scroller) return cursorMessageID(cursor.state)
    const box = scroller.getBoundingClientRect()
    const line = box.top + 100
    const list = [...scroller.querySelectorAll<HTMLElement>("[data-message-id]")].flatMap((element) => {
      const id = element.dataset.messageId
      if (!id) return []
      const rect = element.getBoundingClientRect()
      return [{ id, top: rect.top, bottom: rect.bottom }]
    })
    const shown = list.filter((item) => item.bottom > box.top && item.top < box.bottom)
    const hit = shown.find((item) => item.top <= line && item.bottom >= line)
    if (hit) return hit.id
    const near = [...shown].sort((a, b) => {
      const aDistance = Math.abs(a.top - line)
      const bDistance = Math.abs(b.top - line)
      if (aDistance !== bDistance) return aDistance - bDistance
      return a.top - b.top
    })[0]
    if (near) return near.id
    return list.filter((item) => item.top <= line).at(-1)?.id ?? list[0]?.id ?? cursorMessageID(cursor.state)
  }

  const resumeFrame = useRef<VoidFunction | undefined>(undefined)
  const resume = (behavior?: ScrollBehavior) => {
    cursor.dispatch(CLEAR_CURSOR_EVENT)
    const attempt = follow.beginReturn()
    // Scrolls on the next frame, before it paints. A submit resumes from its key handler right after changing the
    // DOM, where reading the scroll range would force a layout that the frame then repeats. Input that stops
    // following before then makes the attempt stale, and the machine drops it.
    resumeFrame.current?.()
    resumeFrame.current = frameLoop.add(() => {
      resumeFrame.current = undefined
      const before = follow.peek()
      follow.dispatch({ type: "return.run", attempt })
      if (follow.peek() !== before) scrollToEndImpl.current(behavior)
      return false
    })
  }

  const navigateMessage = (offset: number) => {
    const list = visibleUserMessages
    if (list.length === 0) return
    const current = freshCursorMessageID(cursor.state) ?? promptInView()
    const base = current ? list.findIndex((message) => message.id === current) : list.length
    const target = (base === -1 ? list.length : base) + offset
    if (target < 0 || target > list.length) return
    if (target === list.length) {
      resume()
      return
    }
    cursor.dispatch({
      type: "message.jump",
      messageID: list[target].id,
      behavior: "auto",
    })
  }

  const setActiveMessage = (message: SessionMessageUser | undefined) =>
    cursor.dispatch({
      type: "message.select",
      messageID: message?.id,
      following: follow.following(),
    })

  const cursor = useTimelineCursor({
    sessionKey: session.identity.sessionKey,
    sessionID: session.identity.params.id,
    ready: timeline.ready,
    following: follow.following(),
    visibleUserMessages,
    scroller: () => scrollerRef.current,
    anchor,
    revealMessage: (id) => revealMessageImpl.current(id),
    detach,
    toEnd: () => {
      // The route re-applies its hash as an initial apply on a session switch. When the restored view left follow,
      // the page owns the position, so landing here would undo the restore.
      if (!follow.following()) return
      follow.dispatch({ type: "follow" })
      scrollToEndImpl.current()
    },
    historySeekable: () => canSeekHistory(history.current),
    seekHistory: () => dispatchHistoryRef.current(SEEK_REQUESTED_EVENT),
  })

  // A gesture inside a nested scrollable region scrolls that region, not the timeline.
  const markUserScroll = (target?: EventTarget | null) => {
    const scroller = scrollerRef.current
    if (!scroller || !hasFreshCursorOrSeek(cursor.state)) return
    const element = target instanceof Element ? target : undefined
    const nested = element?.closest("[data-scrollable]")
    if (nested && nested !== scroller) return
    cursor.dispatch(SCROLL_MOVED_EVENT)
  }

  // Prefetch two screens ahead of the top edge. Paging on reaching the very top shows the reader the fetched edge of
  // the transcript: they scroll, the page loads, and the view stops until they scroll again.
  const prefetchDistance = () => {
    const scroller = scrollerRef.current
    return scroller ? Math.max(HISTORY_SCROLL_THRESHOLD, scroller.clientHeight * 2) : HISTORY_SCROLL_THRESHOLD
  }

  const onHistoryScroll = () => {
    const scroller = scrollerRef.current
    if (
      !scroller ||
      scroller.scrollTop >= prefetchDistance() ||
      !canRequestScrollPage(history.current) ||
      follow.following()
    )
      return
    dispatchHistoryRef.current(SCROLL_TOP_EVENT)
  }

  // Runs inside the scroll view's ref and resize effects, so it reads the current phase directly.
  const requestFill = () => {
    if (!canRequestFillProbe(history.current) || !follow.following()) return
    dispatchHistoryRef.current(FILL_REQUESTED_EVENT)
  }

  const dispatchHistory = (event: TimelineHistoryEvent) => {
    const current = history.current
    const next = transitionTimelineHistory(current, event)
    if (next.state !== current) {
      history.current = next.state
      bumpHistory((count) => count + 1)
    }
    next.effects.forEach(runHistory)
  }

  const runHistory = (effect: TimelineHistoryEffect) => {
    if (effect.type === "probe.schedule") {
      historyProbe.current?.()
      let load = false
      // Like the scroll state, measures in the shared frame loop's read phase.
      historyProbe.current = frameLoop.addMeasured(
        () => {
          const scroller = scrollerRef.current
          load =
            !!scroller &&
            (effect.probe === "fill"
              ? follow.following() && scroller.scrollHeight <= scroller.clientHeight + 1
              : !follow.following() && scroller.scrollTop < prefetchDistance())
        },
        () => {
          historyProbe.current = undefined
          dispatchHistoryRef.current({
            type: "probe.settled",
            attempt: effect.attempt,
            load,
          })
          return false
        },
      )
      return
    }
    if (effect.type === "probe.cancel") {
      historyProbe.current?.()
      historyProbe.current = undefined
      return
    }
    if (effect.type === "load.start") {
      abortHistoryLoad()
      const previous = oldestMessage
      const load = {
        controller: new AbortController(),
        timer: setTimeout(
          () =>
            dispatchHistoryRef.current({
              type: "page.timed-out",
              attempt: effect.attempt,
            }),
          HISTORY_LOAD_TIMEOUT_MS,
        ),
      }

      // Every outcome settles in the machine, which drops a result whose attempt is no longer current. A landed
      // page answers the reader's own scroll; paging again from here would empty the whole transcript in one burst
      // whenever a page is shorter than the prefetch distance (folded rows are), because the prepend never moves
      // `scrollTop` far enough to end the loop. The next scroll event pages the next page instead.
      const settle = (event: TimelineHistoryEvent) => {
        clearTimeout(load.timer)
        if (historyLoad.current === load) historyLoad.current = undefined
        dispatchHistoryRef.current(event)
      }
      historyLoad.current = load
      timeline.history.loadMore(effect.sessionID, load.controller.signal).then(
        () =>
          settle({
            type: "page.loaded",
            attempt: effect.attempt,
            previous,
            oldest: messages[0]?.id,
            more: timeline.history.more(),
            following: follow.following(),
          }),
        () =>
          settle({
            type: "page.failed",
            attempt: effect.attempt,
          }),
      )
      return
    }
    if (effect.type === "load.abort") {
      abortHistoryLoad()
      return
    }
    clearTimeout(historyCooldown.current)
    historyCooldown.current = undefined
    if (effect.type === "cooldown.cancel") return
    historyCooldown.current = setTimeout(() => {
      historyCooldown.current = undefined
      dispatchHistoryRef.current({
        type: "cooldown.settled",
        attempt: effect.attempt,
        following: follow.following(),
      })
    }, HISTORY_RETRY_COOLDOWN_MS)
  }

  const abortHistoryLoad = () => {
    const load = historyLoad.current
    if (!load) return
    clearTimeout(load.timer)
    load.controller.abort()
    historyLoad.current = undefined
  }

  // Deferred callbacks read the values of the render that scheduled them, so they go through these slots.
  requestFillRef.current = requestFill
  dispatchHistoryRef.current = dispatchHistory

  // A session switch starts at its newest content; the machine outlives one route target, so it is reset here.
  const sessionKey = session.identity.sessionKey
  useEffect(() => {
    follow.dispatch({ type: "follow" })
  }, [sessionKey])

  // A sync carries the tail of the transcript, so it re-runs when the oldest message or readiness changes.
  useEffect(() => {
    const id = session.identity.params.id
    dispatchHistoryRef.current({
      type: "sync",
      target: id
        ? {
            sessionKey: session.identity.sessionKey,
            sessionID: id,
          }
        : undefined,
      ready: timeline.ready,
      more: timeline.history.more(),
      following: follow.following(),
      oldest: oldestMessage,
    })
  }, [oldestMessage, timeline.ready])

  useResizeObserver(
    () => [dock],
    () => {
      // The activity pill floats above the region out of flow, so only the docks, queue and composer count here.
      const next = dockRef.current?.offsetHeight ?? 0
      if (next === inset) return
      const delta = next - inset
      const scroller = scrollerRef.current
      // Measured before the new inset applies: a shrinking region also keeps a reader whose end it uncovers.
      const stick = scroller
        ? follow.following() ||
          scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 10 + Math.max(0, -delta)
        : false
      setInset(next)
      if (stick) scrollToEndImpl.current()
      requestFillRef.current()
    },
  )

  useEffect(
    () => () => {
      dispatchHistoryRef.current(DISPOSED_HISTORY_EVENT)
      resumeFrame.current?.()
    },
    [],
  )

  return {
    actions: {
      navigateMessage,
      page: (direction: 1 | -1) => pageImpl.current(direction),
      // Find and tool reveals move the view like a scroll, so the chosen prompt is no longer where navigation starts.
      revealMessage: (id: string, partID?: string) => {
        cursor.dispatch(SCROLL_MOVED_EVENT)
        revealMessageImpl.current(id, partID)
      },
      revealPart: (target: string) => {
        cursor.dispatch(SCROLL_MOVED_EVENT)
        return revealPartImpl.current(target)
      },
      resume,
      setActiveMessage,
    },
    inset,
    lastUserMessage: timeline.lastUserMessage,
    resource: timeline.resource,
    ready: timeline.ready,
    scroller: () => scrollerRef.current,
    /** The part of the timeline not covered by the composer region. */
    visible: () => visibleRef.current,
    follow,
    view: {
      anchor,
      markUserScroll,
      onHistoryScroll,
      contentResized: () => requestFillRef.current(),
      setDockRef,
      setVisibleRef,
      setRevealMessage: (reveal: (id: string, partID?: string) => void) => {
        revealMessageImpl.current = reveal
      },
      setRevealPart: (reveal: (target: string) => boolean) => {
        revealPartImpl.current = reveal
      },
      // The tool call the route opened the session on, revealed once per history entry.
      reveal: {
        target: () => (revealed.current === location.key ? undefined : revealTarget),
        done: () => {
          revealed.current = location.key
        },
      },
      setScrollRef,
      setScrollToEnd: (scroll: (behavior?: ScrollBehavior) => void) => {
        scrollToEndImpl.current = scroll
      },
      setPage: (scroll: (direction: 1 | -1) => void) => {
        pageImpl.current = scroll
      },
    },
  }
}
export type SessionTimelineInteraction = ReturnType<typeof useSessionTimelineInteraction>
