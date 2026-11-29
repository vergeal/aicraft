/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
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

/** The active timeline's geometry, navigation and history paging, driven from the routed session. */
export function useSessionTimelineInteraction(session: SessionModel) {
  const location = useLocation()
  const revealTarget = (location.state as { reveal?: string } | null)?.reveal
  const timeline = useTimelineModel({ session })
  const [refs, setRefs] = useState<{
    scroller: HTMLDivElement | undefined
    dock: HTMLDivElement | undefined
    visible: HTMLDivElement | undefined
  }>({ scroller: undefined, dock: undefined, visible: undefined })
  const [inset, setInset] = useState(0)

  // The single source of truth for "follow the newest content". The virtualizer feeds it scroll geometry and the
  // reader's input; everything else only expresses explicit intent.
  const follow = useTimelineFollow()
  const detach = () =>
    follow.dispatch({
      type: "detach",
    })
  let scroller: HTMLDivElement | undefined
  // The history entry whose tool call was already revealed.
  let revealed: string | undefined

  // The active timeline's navigation, registered by its virtualizer.
  let revealMessage = (_id: string, _partID?: string) => {}
  let revealPart = (_target: string) => false
  let scrollToEnd = (_behavior?: ScrollBehavior) => {}
  let page = (_direction: 1 | -1) => {}

  const history = useRef(createTimelineHistoryState())
  const [, bumpHistory] = useState(0)
  let historyProbe: (() => void) | undefined
  let historyLoad:
    | {
        controller: AbortController
        timer: ReturnType<typeof setTimeout>
      }
    | undefined
  let historyCooldown: ReturnType<typeof setTimeout> | undefined

  // Changes only when an older page lands or the transcript is replaced, not while a reply streams.
  const messages = timeline.messages
  const oldestMessage = messages[0]?.id
  const visibleUserMessages = timeline.visibleUserMessages
  const anchor = (id: string) => `message-${id}`

  // The prompt at the top of the view, or the last chosen one when no prompt header is mounted there.
  const promptInView = () => {
    if (!scroller) return cursorMessageID(cursor.state)
    const box = scroller.getBoundingClientRect()
    const line = box.top + 100
    const list = [...scroller.querySelectorAll<HTMLElement>("[data-message-id]")].flatMap((element) => {
      const id = element.dataset.messageId
      if (!id) return []
      const rect = element.getBoundingClientRect()
      return [
        {
          id,
          top: rect.top,
          bottom: rect.bottom,
        },
      ]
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
  const cursor = useTimelineCursor({
    sessionKey: session.identity.sessionKey,
    sessionID: session.identity.params.id,
    ready: timeline.ready,
    following: follow.following(),
    visibleUserMessages,
    scroller: () => scroller,
    anchor,
    revealMessage: (id) => revealMessage(id),
    detach,
    toEnd: () => {
      // The route re-applies its hash as an initial apply on a session switch. When the restored view left follow,
      // the page owns the position, so landing here would undo the restore.
      if (!follow.following()) return
      follow.dispatch({
        type: "follow",
      })
      scrollToEnd()
    },
    historySeekable: () => canSeekHistory(history.current),
    seekHistory: () => dispatchHistory(SEEK_REQUESTED_EVENT),
  })
  const setActiveMessage = (message: SessionMessageUser | undefined) =>
    cursor.dispatch({
      type: "message.select",
      messageID: message?.id,
      following: follow.following(),
    })
  let resumeFrame: (() => void) | undefined
  const resume = (behavior?: ScrollBehavior) => {
    cursor.dispatch(CLEAR_CURSOR_EVENT)
    const attempt = follow.beginReturn()
    // Scrolls on the next frame, before it paints. A submit resumes from its key handler right after changing the
    // DOM, where reading the scroll range would force a layout that the frame then repeats. Input that stops
    // following before then makes the attempt stale, and the machine drops it.
    resumeFrame?.()
    resumeFrame = frameLoop.add(() => {
      resumeFrame = undefined
      const before = follow.peek()
      follow.dispatch({
        type: "return.run",
        attempt,
      })
      if (follow.peek() !== before) scrollToEnd(behavior)
      return false
    })
  }
  const navigateMessage = (offset: number) => {
    const messages = visibleUserMessages
    if (messages.length === 0) return
    const current = freshCursorMessageID(cursor.state) ?? promptInView()
    const base = current ? messages.findIndex((message) => message.id === current) : messages.length
    const target = (base === -1 ? messages.length : base) + offset
    if (target < 0 || target > messages.length) return
    if (target === messages.length) {
      resume()
      return
    }
    cursor.dispatch({
      type: "message.jump",
      messageID: messages[target].id,
      behavior: "auto",
    })
  }

  // A gesture inside a nested scrollable region scrolls that region, not the timeline.
  const markUserScroll = (target?: EventTarget | null) => {
    if (!scroller || !hasFreshCursorOrSeek(cursor.state)) return
    const element = target instanceof Element ? target : undefined
    const nested = element?.closest("[data-scrollable]")
    if (nested && nested !== scroller) return
    cursor.dispatch(SCROLL_MOVED_EVENT)
  }
  const setScrollRef = (element: HTMLDivElement | undefined) => {
    scroller = element
    setRefs((current) => (current.scroller === element ? current : { ...current, scroller: element }))
    if (!element) return
    requestFill()
  }

  // Prefetch two screens ahead of the top edge. Paging on reaching the very top shows the reader the fetched edge of
  // the transcript: they scroll, the page loads, and the view stops until they scroll again.
  const prefetchDistance = () =>
    scroller ? Math.max(HISTORY_SCROLL_THRESHOLD, scroller.clientHeight * 2) : HISTORY_SCROLL_THRESHOLD
  const onHistoryScroll = () => {
    if (
      !scroller ||
      scroller.scrollTop >= prefetchDistance() ||
      !canRequestScrollPage(history.current) ||
      follow.following()
    )
      return
    dispatchHistory(SCROLL_TOP_EVENT)
  }

  // Runs inside the virtualizer's ref and resize effects, so it reads the current phase directly.
  const requestFill = () => {
    if (!canRequestFillProbe(history.current) || !follow.following()) return
    dispatchHistory(FILL_REQUESTED_EVENT)
  }
  function dispatchHistory(event: TimelineHistoryEvent) {
    const current = history.current
    const next = transitionTimelineHistory(current, event)
    if (next.state !== current) {
      history.current = next.state
      bumpHistory((count) => count + 1)
    }
    next.effects.forEach(runHistory)
  }
  function runHistory(effect: TimelineHistoryEffect) {
    if (effect.type === "probe.schedule") {
      historyProbe?.()
      let load = false
      // Like the scroll state, measures in the shared frame loop's read phase.
      historyProbe = frameLoop.addMeasured(
        () => {
          load =
            !!scroller &&
            (effect.probe === "fill"
              ? follow.following() && scroller.scrollHeight <= scroller.clientHeight + 1
              : !follow.following() && scroller.scrollTop < prefetchDistance())
        },
        () => {
          historyProbe = undefined
          dispatchHistory({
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
      historyProbe?.()
      historyProbe = undefined
      return
    }
    if (effect.type === "load.start") {
      abortHistoryLoad()
      const previous = oldestMessage
      const load = {
        controller: new AbortController(),
        timer: setTimeout(
          () =>
            dispatchHistory({
              type: "page.timed-out",
              attempt: effect.attempt,
            }),
          HISTORY_LOAD_TIMEOUT_MS,
        ),
      }

      // Every outcome settles in the machine, which drops a result whose attempt is no longer current. A landed page
      // answers the reader's own scroll; paging again from here would empty the whole transcript in one burst whenever
      // a page is shorter than the prefetch distance (folded rows are), because the prepend never moves `scrollTop`
      // far enough to end the loop. The next scroll event pages the next page instead.
      const settle = (event: TimelineHistoryEvent) => {
        clearTimeout(load.timer)
        if (historyLoad === load) historyLoad = undefined
        dispatchHistory(event)
      }
      historyLoad = load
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
    clearTimeout(historyCooldown)
    historyCooldown = undefined
    if (effect.type === "cooldown.cancel") return
    historyCooldown = setTimeout(() => {
      historyCooldown = undefined
      dispatchHistory({
        type: "cooldown.settled",
        attempt: effect.attempt,
        following: follow.following(),
      })
    }, HISTORY_RETRY_COOLDOWN_MS)
  }
  function abortHistoryLoad() {
    if (!historyLoad) return
    clearTimeout(historyLoad.timer)
    historyLoad.controller.abort()
    historyLoad = undefined
  }

  // A sync carries the tail of the transcript, so it re-runs when the oldest message or readiness changes.
  useEffect(() => {
    const id = session.identity.params.id
    dispatchHistory({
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

  useResizeObserver(() => [refs.dock], () => {
    // The activity pill floats above the region out of flow, so only the docks, queue and composer count here.
    const dpr = window.devicePixelRatio || 1
    const next = Math.round(((refs.dock?.offsetHeight ?? 0) * dpr) / dpr)
    if (next === inset) return
    const delta = next - inset

    // Measured before the new inset applies: a shrinking region also keeps a reader whose end it uncovers.
    const stick = scroller
      ? follow.following() ||
        scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 10 + Math.max(0, -delta)
      : false
    setInset(next)
    if (stick) scrollToEnd()
    requestFill()
  })

  useEffect(
    () => () => {
      dispatchHistory(DISPOSED_HISTORY_EVENT)
      resumeFrame?.()
    },
    [],
  )
  return {
    actions: {
      navigateMessage,
      page: (direction: 1 | -1) => page(direction),
      // Find and tool reveals move the view like a scroll, so the chosen prompt is no longer where navigation starts.
      revealMessage: (id: string, partID?: string) => {
        cursor.dispatch(SCROLL_MOVED_EVENT)
        revealMessage(id, partID)
      },
      revealPart: (target: string) => {
        cursor.dispatch(SCROLL_MOVED_EVENT)
        return revealPart(target)
      },
      resume,
      setActiveMessage,
    },
    inset: () => inset,
    lastUserMessage: timeline.lastUserMessage,
    resource: timeline.resource,
    ready: timeline.ready,
    scroller: () => refs.scroller,
    /** The part of the timeline not covered by the composer region. */
    visible: () => refs.visible,
    follow,
    view: {
      anchor,
      markUserScroll,
      onHistoryScroll,
      contentResized: () => {
        requestFill()
      },
      setDockRef: (element: HTMLDivElement | undefined) =>
        setRefs((current) => (current.dock === element ? current : { ...current, dock: element })),
      setVisibleRef: (element: HTMLDivElement | undefined) =>
        setRefs((current) => (current.visible === element ? current : { ...current, visible: element })),
      setRevealMessage: (reveal: (id: string, partID?: string) => void) => {
        revealMessage = reveal
      },
      setRevealPart: (reveal: (target: string) => boolean) => {
        revealPart = reveal
      },
      // The tool call the route opened the session on, revealed once per history entry.
      reveal: {
        target: () => (revealed === location.key ? undefined : revealTarget),
        done: () => {
          revealed = location.key
        },
      },
      setScrollRef,
      setScrollToEnd: (scroll: (behavior?: ScrollBehavior) => void) => {
        scrollToEnd = scroll
      },
      setPage: (scroll: (direction: 1 | -1) => void) => {
        page = scroll
      },
    },
  }
}
export type SessionTimelineInteraction = ReturnType<typeof useSessionTimelineInteraction>
