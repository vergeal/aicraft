import type { SessionMessageUser } from "@aicraft/client/promise"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import { useLocation } from "@solidjs/router"
import { createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js"
import { createStore } from "solid-js/store"
import { frameLoop } from "@aicraft/ui/motion"
import type { SessionModel } from "../model"
import { createTimelineCursor } from "./cursor"
import {
  CLEAR_CURSOR_EVENT,
  cursorMessageID,
  freshCursorMessageID,
  hasFreshCursorOrSeek,
  SCROLL_MOVED_EVENT,
} from "./cursor-machine"
import { createTimelineFollow } from "./follow"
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
import { createTimelineModel } from "./model"

export function createSessionTimelineInteraction(session: SessionModel) {
  const location = useLocation<{ reveal?: string }>()
  const timeline = createTimelineModel({ session })

  const [state, setState] = createStore<{
    /** The composer region's height; the timeline scrolls on underneath it and fades out at its top. */
    inset: number
    refs: {
      scroller: HTMLDivElement | undefined
      dock: HTMLDivElement | undefined
      visible: HTMLDivElement | undefined
    }
  }>({
    inset: 0,
    refs: {
      scroller: undefined,
      dock: undefined,
      visible: undefined,
    },
  })

  // The single source of truth for "follow the newest content". The virtualizer feeds it scroll geometry and the
  // reader's input; everything else only expresses explicit intent.
  const follow = createTimelineFollow(session.identity.sessionKey)
  const detach = () => follow.dispatch({ type: "detach" })

  let scroller: HTMLDivElement | undefined
  // The history entry whose tool call was already revealed.
  let revealed: string | undefined

  // The active timeline's navigation, registered by its virtualizer.
  let revealMessage = (_id: string, _partID?: string) => {}

  let revealPart = (_target: string) => false

  let scrollToEnd = (_behavior?: ScrollBehavior) => {}

  let page = (_direction: 1 | -1) => {}

  const [historyState, setHistoryState] = createSignal(createTimelineHistoryState())
  let historyProbe: (() => void) | undefined
  let historyLoad: { controller: AbortController; timer: ReturnType<typeof setTimeout> } | undefined
  let historyCooldown: ReturnType<typeof setTimeout> | undefined
  // Changes only when an older page lands or the transcript is replaced, not while a reply streams.
  const oldestMessage = createMemo(() => timeline.messages()[0]?.id)
  const visibleUserMessages = timeline.visibleUserMessages
  const anchor = (id: string) => `message-${id}`

  // The prompt at the top of the view, or the last chosen one when no prompt header is mounted there.
  const promptInView = () => {
    if (!scroller) return cursorMessageID(untrack(cursor.state))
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

    return list.filter((item) => item.top <= line).at(-1)?.id ?? list[0]?.id ?? cursorMessageID(untrack(cursor.state))
  }

  const setActiveMessage = (message: SessionMessageUser | undefined) =>
    cursor.dispatch({ type: "message.select", messageID: message?.id, following: untrack(follow.following) })

  const cursor = createTimelineCursor({
    sessionKey: session.identity.sessionKey,
    sessionID: () => session.identity.params.id,
    ready: timeline.ready,
    following: follow.following,
    visibleUserMessages,
    scroller: () => scroller,
    anchor,
    revealMessage: (id) => revealMessage(id),
    detach,
    toEnd: () => {
      // The route re-applies its hash as an initial apply on a session switch. When the restored view left follow,
      // the page owns the position, so landing here would undo the restore.
      if (!follow.following()) return

      follow.dispatch({ type: "follow" })
      scrollToEnd()
    },
    historySeekable: () => canSeekHistory(historyState()),
    seekHistory: () => dispatchHistory(SEEK_REQUESTED_EVENT),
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
      follow.dispatch({ type: "return.run", attempt })

      if (follow.peek() !== before) scrollToEnd(behavior)

      return false
    })
  }

  const navigateMessage = (offset: number) => {
    const messages = visibleUserMessages()

    if (messages.length === 0) return
    const current = freshCursorMessageID(untrack(cursor.state)) ?? promptInView()
    const base = current ? messages.findIndex((message) => message.id === current) : messages.length
    const target = (base === -1 ? messages.length : base) + offset

    if (target < 0 || target > messages.length) return

    if (target === messages.length) {
      resume()

      return
    }

    cursor.dispatch({ type: "message.jump", messageID: messages[target].id, behavior: "auto" })
  }

  // A gesture inside a nested scrollable region scrolls that region, not the timeline.
  const markUserScroll = (target?: EventTarget | null) => {
    if (!scroller || !hasFreshCursorOrSeek(untrack(cursor.state))) return
    const element = target instanceof Element ? target : undefined
    const nested = element?.closest("[data-scrollable]")

    if (nested && nested !== scroller) return
    cursor.dispatch(SCROLL_MOVED_EVENT)
  }

  // A detached reader who keeps wheeling at the very top asks for the next older page. A scroll event cannot carry
  // that: once `scrollTop` reaches 0 the element stops scrolling, so without this the transcript would stop paging
  // at the first page and the top of the view would stay a turn header with its prompt still unloaded.
  const onHistoryWheel = (event: WheelEvent) => {
    if (!scroller || event.deltaY >= 0 || scroller.scrollTop > 0) return
    const target = event.target instanceof Element ? event.target : undefined
    const nested = target?.closest("[data-scrollable]")

    if (nested && nested !== scroller) return
    if (!canRequestScrollPage(untrack(historyState))) return
    dispatchHistory(SCROLL_TOP_EVENT)
  }

  let wheelScroller: HTMLDivElement | undefined

  const setScrollRef = (element: HTMLDivElement | undefined) => {
    wheelScroller?.removeEventListener("wheel", onHistoryWheel)
    wheelScroller = element
    scroller = element
    setState("refs", "scroller", element)

    if (!element) return
    element.addEventListener("wheel", onHistoryWheel, { passive: true })
    requestFill()
  }

  // Prefetch two screens ahead of the top edge. Paging on reaching the very top shows the reader the fetched edge of
  // the transcript: they scroll, the page loads, and the view stops until they scroll again.
  const prefetchDistance = () => (scroller ? Math.max(HISTORY_SCROLL_THRESHOLD, scroller.clientHeight * 2) : HISTORY_SCROLL_THRESHOLD)

  const onHistoryScroll = () => {
    if (
      !scroller ||
      scroller.scrollTop >= prefetchDistance() ||
      !canRequestScrollPage(untrack(historyState)) ||
      untrack(follow.following)
    )
      return
    dispatchHistory(SCROLL_TOP_EVENT)
  }

  // Runs inside the virtualizer's ref and resize effects, so it reads untracked: they must not rerun on each phase.
  const requestFill = () => {
    if (!canRequestFillProbe(untrack(historyState)) || !untrack(follow.following)) return
    dispatchHistory(FILL_REQUESTED_EVENT)
  }

  function dispatchHistory(event: TimelineHistoryEvent) {
    untrack(() => {
      const current = historyState()
      const next = transitionTimelineHistory(current, event)

      if (next.state !== current) setHistoryState(next.state)
      next.effects.forEach(runHistory)
    })
  }

  function runHistory(effect: TimelineHistoryEffect) {
    if (effect.type === "probe.schedule") {
      historyProbe?.()
      let load = false
      // Like the scroll state, measures in the shared frame loop's read phase.
      historyProbe = frameLoop.addMeasured(
        () => {
          // A cached view is detached while it reactivates, and a detached view measures zero: `0 <= 0 + 1`
          // would read as "the page leaves no room for older messages" and page the whole transcript in one
          // burst. Only a laid-out view may answer the fill question.
          load =
            !!scroller &&
            (effect.probe === "fill"
              ? follow.following() && scroller.scrollHeight > 0 && scroller.scrollHeight <= scroller.clientHeight + 1
              : !follow.following() && scroller.scrollTop < prefetchDistance())
        },
        () => {
          historyProbe = undefined
          dispatchHistory({ type: "probe.settled", attempt: effect.attempt, load })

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
      const previous = oldestMessage()

      const load = {
        controller: new AbortController(),
        timer: setTimeout(
          () => dispatchHistory({ type: "page.timed-out", attempt: effect.attempt }),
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
            oldest: oldestMessage(),
            more: timeline.history.more(),
            following: follow.following(),
          }),
        () => settle({ type: "page.failed", attempt: effect.attempt }),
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
      dispatchHistory({ type: "cooldown.settled", attempt: effect.attempt, following: follow.following() })
    }, HISTORY_RETRY_COOLDOWN_MS)
  }

  function abortHistoryLoad() {
    if (!historyLoad) return
    clearTimeout(historyLoad.timer)
    historyLoad.controller.abort()
    historyLoad = undefined
  }

  createEffect(() => {
    const id = session.identity.params.id

    dispatchHistory({
      type: "sync",
      target: id ? { sessionKey: session.identity.sessionKey(), sessionID: id } : undefined,
      ready: timeline.ready(),
      more: timeline.history.more(),
      following: follow.following(),
      oldest: oldestMessage(),
    })
  })
  createResizeObserver(
    () => state.refs.dock,
    (_rect, _element, entry) => {
      // The activity pill floats above the region out of flow, so only the docks, queue and composer count here.
      const dpr = window.devicePixelRatio || 1
      const next = Math.round((entry.borderBoxSize[0]?.blockSize ?? 0) * dpr) / dpr

      if (next === state.inset) return
      const delta = next - state.inset

      // Measured before the new inset applies: a shrinking region also keeps a reader whose end it uncovers.
      const stick = scroller
        ? follow.following() ||
          scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 10 + Math.max(0, -delta)
        : false

      setState("inset", next)

      if (stick) scrollToEnd()

      requestFill()
    },
  )
  onCleanup(() => {
    dispatchHistory(DISPOSED_HISTORY_EVENT)
    wheelScroller?.removeEventListener("wheel", onHistoryWheel)

    resumeFrame?.()
  })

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
    inset: () => state.inset,
    lastUserMessage: timeline.lastUserMessage,
    resource: timeline.resource,
    ready: timeline.ready,
    scroller: () => state.refs.scroller,
    /** The part of the timeline not covered by the composer region. */
    visible: () => state.refs.visible,
    follow,
    view: {
      anchor,
      markUserScroll,
      onHistoryScroll,
      contentResized: () => {
        requestFill()
      },
      setDockRef: (element: HTMLDivElement | undefined) => {
        setState("refs", "dock", element)
      },
      setVisibleRef: (element: HTMLDivElement | undefined) => {
        setState("refs", "visible", element)
      },
      setRevealMessage: (reveal: (id: string, partID?: string) => void) => {
        revealMessage = reveal
      },
      setRevealPart: (reveal: (target: string) => boolean) => {
        revealPart = reveal
      },
      // The tool call the route opened the session on, revealed once per history entry.
      reveal: {
        target: () => (revealed === location.key ? undefined : location.state?.reveal),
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

export type SessionTimelineInteraction = ReturnType<typeof createSessionTimelineInteraction>
