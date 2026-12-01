/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react"
import type { SessionMessageInfo } from "@aicraft/client/promise"
import { Icon } from "@aicraft/ui/icon"
import { ScrollView } from "@aicraft/ui/scroll-view"
import { AnswerPage, type CollapseTiming, type FoldedReplies, type TranscriptView } from "@aicraft/session-ui/answer"
import type { SessionUserActions } from "@aicraft/session-ui/actions"
import { useLanguage } from "@/runtime/i18n/language"
import { usePluginHost } from "@/runtime/plugin/host"
import { usePluginAttachment } from "@/runtime/plugin/attachment"
import { useData } from "@/runtime/server/current"
import { revealInTimeline } from "./answer-reveal"
import type { TimelineFollow } from "./follow"
import { END_EPSILON, MIN_OVERFLOW, ZOOM_SLACK, needsEndProbe } from "./machine"
import { readPosition, writePosition, type SavedPosition } from "./position"

const SAVE_DELAY = 200

/**
 * The remembered row's key carries its message id; the anchor page is fetched by that id.
 */
const anchorMessageID = (key: string) => key.match(/msg_[0-9A-Za-z]+/)?.[0]

/** A scroll has come to rest once no new offset arrives for this long. */
const SCROLL_SETTLE_DELAY = 120

/** Rows still settle after a placement lands (markdown, fold metrics); reveal only once the height stops moving. */
const RESTORE_SETTLE_MS = 60

/** The fade that carries the rows back in when the restore gate lifts. */
const RESTORE_REVEAL_MS = 200

/** The gate's final write needs two paint frames before the reveal. Timers, not rAF: a hidden window freezes rAF. */
const RESTORE_GATE_FRAME_MS = 16

/** A stream that never rests must not strand the gate: this watchdog settles the attempt whatever else is pending. */
const RESTORE_HARD_MS = 3000

/** A hot session places from rows already in the transcript, so the reveal waits only one render frame. */
const RESTORE_LOCAL_SETTLE_MS = 8

/** A streaming session grows the height forever, so a placed restore reveals by this deadline even while growing. */
const RESTORE_REVEAL_MAX_MS = 600

/** The serial leading-turn enrich loop pauses between pages; a row count change inside this window is a gap. */
const LEADING_PAGE_GAP = 150

/** A landing owes exactly one write; this deadline expires the intent so a scrollbar drag is not pulled back. */
const LAND_WINDOW = 3000

export type AnswerTimelineProps = {
  header: ReactElement
  showHeader: boolean
  activity: ReactElement
  messages: readonly SessionMessageInfo[]
  /** Inputs still queued behind the active turn, so a delivered-only wake can split its own block. */
  pendingInputIDs?: ReadonlySet<string>
  /** The session these messages belong to, so a message action addresses the right session. */
  sessionID?: string
  actions?: SessionUserActions
  view?: TranscriptView
  collapseTiming?: CollapseTiming
  foldedReplies?: FoldedReplies
  bottomInset: number
  /** Session identity for the remembered reading position. */
  positionKey?: string
  /**
   * The view is the routed session. A cached view keeps its scope but loses its DOM node on a session switch, so
   * every activation re-reads the remembered position instead of trusting first-mount state.
   */
  active?: boolean
  /** The single source of truth for "follow the newest content". */
  follow: TimelineFollow
  /** The page is about to restore a mid-transcript position, so the host must not scroll to the end. */
  onRestore?: () => void
  /** The remembered row is not loaded, so the host must resume following the newest content instead. */
  onRestoreMiss?: () => void
  setScrollRef: (element: HTMLDivElement | undefined) => void
  setVisibleRef?: (element: HTMLDivElement | undefined) => void
  onUserScroll: (target?: EventTarget | null) => void
  onHistoryScroll: () => void
  onContentResize: () => void
  setRevealMessage?: (reveal: (id: string, partID?: string) => void) => void
  setRevealPart?: (reveal: (target: string) => boolean) => void
  setScrollToEnd?: (scroll: (behavior?: ScrollBehavior) => void) => void
  setPage?: (scroll: (direction: 1 | -1) => void) => void
}

/**
 * What the timeline renders from. Only the gate's outward face is React state; every offset, timer and claim lives
 * in the runtime object, because the browser owns those facts and a render must never be able to reset them.
 */
type GateState = {
  pending: boolean
  seeking: boolean
  tick: number
  settled: boolean
  reveal: boolean
}

const CLOSED_GATE: GateState = { pending: false, seeking: false, tick: 0, settled: false, reveal: false }

/**
 * The scrolling half of the conversation column, created once per mount.
 *
 * Solid ran the component body once, so its plain `let` bindings *were* the timeline's state. Translated literally
 * into React, those same bindings are re-initialized on every render: the viewport reads back as `undefined`, the
 * scroll handler returns at its first guard, and a restore can never reach the row it remembers. This object holds
 * that state instead, and the component only publishes props into it and renders from the gate it reports.
 */
function createTimelineRuntime(
  publish: (gate: GateState) => void,
  dependencies: {
    readonly follow: TimelineFollow
    readonly data: ReturnType<typeof useData>
  },
) {
  const gate: GateState = { ...CLOSED_GATE }
  let viewport: HTMLDivElement | undefined
  let props: AnswerTimelineProps | undefined
  let disposed = false
  let animationFrame: number | undefined

  // --- timers ----------------------------------------------------------------------------------------------------
  let saveTimer: number | undefined
  let scrollSettleTimer: number | undefined
  let landingTimer: number | undefined
  let settleTimer: number | undefined
  let gateTimer: number | undefined
  let revealTimer: number | undefined
  let restoreTimer: number | undefined

  // --- reading position ------------------------------------------------------------------------------------------
  let lastPosition: SavedPosition | undefined
  /** A restore that could not find its row holds the saved record until the reader's own gesture moves. */
  let holdPosition = false
  let activationAnchor: SavedPosition | undefined

  // --- the restore attempt ---------------------------------------------------------------------------------------
  let restorePlaced = false
  let restorePlacedAt = 0
  let lastRowsChange = 0
  let restoreLocal = false
  let restoreLanding = false
  let revealTop = 0
  /** The placed row's top edge as the placement write left it, corrected back on every height change. */
  let placedAnchor: { top: number } | undefined
  let restoreGeneration = 0
  let seekController: AbortController | undefined

  // --- scroll geometry as last read ------------------------------------------------------------------------------
  let lastScrollTop = 0
  let lastMaxScroll = 0
  let lastContentHeight = 0

  let pageReveal: ((id: string, partID?: string) => boolean) | undefined
  let contentObserver: ResizeObserver | undefined
  let contentWatcher: MutationObserver | undefined

  const current = () => props
  const following = () => dependencies.follow.following()
  const messageCount = () => props?.messages.length ?? 0

  const setGate = (next: Partial<GateState>) => {
    if (disposed) return
    const merged = { ...gate, ...next }
    if (
      merged.pending === gate.pending &&
      merged.seeking === gate.seeking &&
      merged.tick === gate.tick &&
      merged.settled === gate.settled &&
      merged.reveal === gate.reveal
    )
      return
    gate.pending = merged.pending
    gate.seeking = merged.seeking
    gate.tick = merged.tick
    gate.settled = merged.settled
    gate.reveal = merged.reveal
    publish(gate)
  }

  const savedPosition = () => readPosition(current()?.positionKey)

  /**
   * A following view writes `scrollTop` itself on every growth. The browser's own scroll anchoring would add a second
   * correction to the same container, and the two together move the rows the reader is watching. A detached reader
   * keeps the browser's anchoring: nothing writes their offset then.
   */
  const applyAnchoring = () => {
    if (!viewport) return
    viewport.style.overflowAnchor =
      following() || gate.pending || dependencies.follow.anchor() !== undefined ? "none" : "auto"
  }

  /**
   * Where the reader left is a fact about the viewport, not the follow intent: the machine can still read `following`
   * after an upward wheel, so `bottom` taken from it would be true for a reader sitting mid-transcript.
   */
  const atEnd = () => {
    if (!viewport) return false
    // A session that has not loaded its rows yet has scrollHeight === clientHeight, where "at the end" is trivially
    // true. Recording that would mark a reader who never moved as having left at the bottom.
    if (viewport.scrollHeight <= viewport.clientHeight + END_EPSILON) return false
    return viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - END_EPSILON
  }

  const flushPosition = () => {
    if (!lastPosition) return
    writePosition(current()?.positionKey, lastPosition)
  }

  const rememberPosition = (position: { key: string; offset: number }) => {
    if (holdPosition) return
    lastPosition = { ...position, bottom: atEnd() }
    if (saveTimer !== undefined) clearTimeout(saveTimer)
    saveTimer = window.setTimeout(() => {
      saveTimer = undefined
      flushPosition()
    }, SAVE_DELAY)
  }

  /** Every loaded row is in the document, so a reveal scrolls straight to its target. */
  const reveal = (id: string, partID?: string) => {
    if (!viewport) return false
    // The page knows which entry owns a row and can mount it; the DOM search only reaches rows already loaded.
    if (pageReveal?.(id, partID)) return true
    return revealInTimeline(viewport, id, partID)
  }
  const revealTarget = (target: string) => {
    if (!viewport) return false
    if (pageReveal?.(target)) return true
    return revealInTimeline(viewport, target)
  }

  /**
   * The end is one value and one write. A smooth scroll would aim at the height it started from, and a growing reply
   * outruns it. History pages above keep the offset anchored, so a viewport already there owes no write.
   */
  const stickToEnd = () => {
    if (!viewport) return
    if (viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 0) return
    viewport.scrollTop = viewport.scrollHeight
  }

  /** A landing write reports back so the machine stops owing it, and clears its deadline. */
  const settleLanding = () => {
    dependencies.follow.dispatch({ type: "landed" })
    if (landingTimer !== undefined) clearTimeout(landingTimer)
    landingTimer = undefined
  }

  const landOnEnd = () => {
    if (!viewport || !following()) return
    stickToEnd()
    settleLanding()
  }

  const jumpToLatest = () => {
    settleRestore("end")
    dependencies.follow.dispatch({ type: "follow" })
    stickToEnd()
  }

  /**
   * After a placement the landing is the row's screen position, not the offset number: re-measure the placed row in
   * the observer frame that saw the height change, and give the offset back the difference, before paint.
   */
  const correctPlacedAnchor = (key: string) => {
    if (!placedAnchor || !viewport) return
    const row = viewport.querySelector<HTMLElement>(`[data-answer-key="${CSS.escape(key)}"]`)
    if (!row) return
    const delta = row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - placedAnchor.top
    if (Math.abs(delta) > 1) viewport.scrollTop += delta
  }

  /**
   * This activation owes the view a landing. The intent lives in the follow machine's `landing` state, so the clamp a
   * reinsert produces cannot be mistaken for the reader leaving the end. The timer only expires the intent, which
   * keeps a scrollbar drag from being pulled back forever.
   */
  const startLanding = () => {
    if (landingTimer !== undefined) clearTimeout(landingTimer)
    dependencies.follow.dispatch({ type: "landing.start", deadline: performance.now() + LAND_WINDOW })
    landingTimer = window.setTimeout(() => {
      landingTimer = undefined
      dependencies.follow.dispatch({ type: "landing.expire", now: performance.now() })
    }, LAND_WINDOW)
    landOnEnd()
  }

  const scheduleSettled = () => {
    if (scrollSettleTimer !== undefined) clearTimeout(scrollSettleTimer)
    scrollSettleTimer = window.setTimeout(() => {
      scrollSettleTimer = undefined
      if (!viewport) return
      // Under page zoom the furthest offset Chrome reaches can sit a few pixels short of the visual end, so the
      // probe the machine asks for is the only one allowed to accept that slack.
      const slack = needsEndProbe(dependencies.follow.peek()) ? ZOOM_SLACK : END_EPSILON
      dependencies.follow.dispatch({
        type: "scroll.settled",
        atReachableEnd: viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= slack,
      })
    }, SCROLL_SETTLE_DELAY)
  }

  /**
   * Both gated paths (a remembered-row restore and a plain landing) share one hard deadline, so no path can leave the
   * view hidden if placement, reveal scheduling or a fetch goes missing.
   */
  const armRestoreDeadline = () => {
    if (restoreTimer !== undefined) clearTimeout(restoreTimer)
    restoreTimer = window.setTimeout(() => {
      restoreTimer = undefined
      if (!gate.pending || gate.settled) return
      if (restorePlaced) finishRestore()
      else settleRestore("end")
    }, RESTORE_HARD_MS)
  }

  const beginRestore = (saved: SavedPosition) => {
    activationAnchor = saved
    restorePlaced = false
    restorePlacedAt = 0
    restoreLocal = false
    restoreLanding = false
    placedAnchor = undefined
    setGate({ pending: true, settled: false })
    armRestoreDeadline()
    const input = current()
    const sessionID = input?.sessionID
    const messageID = anchorMessageID(saved.key)
    if (!sessionID || !messageID) return
    // The anchor row is in the transcript already (a hot session): the page places it without waiting on anything, so
    // skip the fetch and let the reveal take the short settle instead of the quiet window.
    restoreLocal = input?.messages.some((item) => item.id === messageID) === true
    if (restoreLocal) {
      // Nothing pages in, so a placement miss is decided at once. Undo a synchronous seek claim that raced a message
      // write between the claim and here.
      if (!seekController) setGate({ seeking: false })
      return
    }
    const controller = new AbortController()
    const generation = restoreGeneration
    seekController = controller
    setGate({ seeking: true })
    void dependencies.data.session.message.loadAround(sessionID, messageID, { signal: controller.signal }).then(
      (result) => {
        if (generation !== restoreGeneration || seekController !== controller) return
        seekController = undefined
        setGate({ seeking: false })
        // "loaded" means the row is in the transcript now: the page's rows effect places it under the gate.
        if (result === "head") settleRestore("top")
        else if (result === "missing") {
          settleRestore("end")
          healStaleAnchor(saved, true)
        }
      },
      () => {
        if (generation !== restoreGeneration || seekController !== controller) return
        // The fetch failed; clearing `seeking` lets the page's watchdog decide the miss.
        seekController = undefined
        setGate({ seeking: false })
      },
    )
  }

  const abortSeek = () => {
    seekController?.abort()
    seekController = undefined
    setGate({ seeking: false })
  }

  /**
   * Two frames after the final write: the placement paints once while still hidden, then the reveal shows a single
   * position with a short fade. Timers rather than rAF: a backgrounded window freezes rAF and would strand the gate.
   */
  const closeRestoreGate = () => {
    const generation = restoreGeneration
    // The frame the reveal waits for is also the last recheck: async rendering can grow the transcript inside it, and
    // revealing mid-growth would hand the reader the following writes as jumps.
    const gateHeight = viewport?.scrollHeight ?? 0
    const step = () => {
      if (generation !== restoreGeneration) return
      if (restoreLanding && viewport && viewport.scrollHeight !== gateHeight) {
        setGate({ settled: false })
        scheduleReveal()
        return
      }
      setGate({ pending: false, reveal: true })
      if (revealTimer !== undefined) clearTimeout(revealTimer)
      revealTimer = window.setTimeout(() => {
        revealTimer = undefined
        setGate({ reveal: false })
      }, RESTORE_REVEAL_MS)
    }
    if (settleTimer !== undefined) clearTimeout(settleTimer)
    if (gateTimer !== undefined) clearTimeout(gateTimer)
    gateTimer = window.setTimeout(step, RESTORE_GATE_FRAME_MS)
  }

  /**
   * A landing decided without row placement. Ending the page's attempt first stops its watchdog and page-in retries
   * from writing after this decision, so the gate release shows exactly one position.
   */
  const settleRestore = (mode: "top" | "end") => {
    if (!gate.pending || gate.settled) return
    abortSeek()
    setGate({ settled: true })
    restoreLanding = false
    if (mode === "top" && viewport) viewport.scrollTop = 0
    if (mode === "end" && viewport) {
      dependencies.follow.dispatch({ type: "follow" })
      stickToEnd()
      revealTop = viewport.scrollTop
    }
    closeRestoreGate()
  }

  /** The page placed the remembered row and the heights have stopped moving: reveal the settled transcript. */
  const finishRestore = () => {
    if (!gate.pending || gate.settled) return
    abortSeek()
    setGate({ settled: true })
    closeRestoreGate()
  }

  /**
   * A cold transcript keeps growing while history pages in: a load is in flight, or the row count changed so recently
   * that the serial leading-turn enrich loop is almost certainly between pages. Revealing mid-claim shows the
   * following page pulls as jumps, so those keep the gate shut.
   */
  const growthClaimed = () => {
    const landingSession = current()?.sessionID
    return (
      (landingSession !== undefined && dependencies.data.session.message.loading(landingSession)) ||
      performance.now() - lastRowsChange < LEADING_PAGE_GAP
    )
  }

  const scheduleReveal = () => {
    if (gate.settled || settleTimer !== undefined) return
    const quiet = restoreLocal
      ? RESTORE_LOCAL_SETTLE_MS
      : restoreLanding && growthClaimed()
        ? RESTORE_GATE_FRAME_MS
        : performance.now() - restorePlacedAt >= RESTORE_REVEAL_MAX_MS
          ? 0
          : RESTORE_SETTLE_MS
    // The tick compares against this snapshot, not against values the observer keeps refreshing: growth between the
    // schedule and the tick must re-arm the window instead of looking quiet.
    const snapshot = viewport ? { height: viewport.scrollHeight, rows: messageCount() } : undefined
    settleTimer = window.setTimeout(() => {
      settleTimer = undefined
      if (!viewport || !gate.pending) return
      if (restoreLanding) {
        // A landing shows the newest content, so it releases once nothing moves anymore.
        if (growthClaimed()) {
          scheduleReveal()
          return
        }
        if (snapshot && (viewport.scrollHeight !== snapshot.height || messageCount() !== snapshot.rows)) {
          scheduleReveal()
          return
        }
        if (!atEnd()) landOnEnd()
        finishRestore()
        return
      }
      // Growth below the reader's row is not a move: the offset itself must stop changing before the reveal.
      if (Math.abs(viewport.scrollTop - revealTop) > 1) {
        revealTop = viewport.scrollTop
        scheduleReveal()
        return
      }
      finishRestore()
    }, quiet)
  }

  /**
   * A remembered anchor that can never be placed again has to stop costing every activation. Mark the saved position
   * as an end exit so the next activation takes the plain landing path; a failed fetch keeps the memory.
   */
  const healStaleAnchor = (saved: SavedPosition | undefined, anchorGone: boolean) => {
    if (!saved || saved.bottom || !viewport) return
    const messageID = anchorMessageID(saved.key)
    if (!messageID) return
    const input = current()
    const inWindow = input?.messages.some((item) => item.id === messageID) === true
    const rowMissing = !viewport.querySelector(`[data-answer-key="${CSS.escape(saved.key)}"]`)
    if (anchorGone || (inWindow && rowMissing)) {
      lastPosition = { ...saved, bottom: true }
      flushPosition()
    }
  }

  const restoreMissed = () => {
    holdPosition = true
    settleRestore("end")
    healStaleAnchor(activationAnchor ?? lastPosition, false)
    current()?.onRestoreMiss?.()
  }

  // --- the activation --------------------------------------------------------------------------------------------
  // A session switch moves this cached view out of the document and back. Re-arm the landing here: the rows measure
  // again on the next activation, so the view must not keep the settled state it reached before leaving.
  const activate = () => {
    restoreGeneration += 1
    // Open the gate synchronously for a remembered mid-transcript row: the reinsertion must never paint a frame at
    // the clamped offset while the microtask below is still queued.
    const armed = savedPosition()
    if (armed && !armed.bottom) {
      setGate({ pending: true })
      activationAnchor = armed
      // Claim the seek before any microtask runs: the page's first placement attempt lands with the mutation observer,
      // ahead of the queued beginRestore, and an unclaimed fetch would read as "nobody is fetching".
      const messageID = anchorMessageID(armed.key)
      const input = current()
      if (messageID && input?.messages.some((item) => item.id === messageID) !== true) setGate({ seeking: true })
    }
    // Same timing as the page's restore: decide the landing after the DOM insert, before the reinsertion's scroll
    // event reaches the machine.
    queueMicrotask(() => {
      if (disposed) return
      const saved = savedPosition()
      // A new activation supersedes any attempt still in flight from the last one.
      const generation = ++restoreGeneration
      if (generation !== restoreGeneration) return
      abortSeek()
      if (settleTimer !== undefined) clearTimeout(settleTimer)
      settleTimer = undefined
      if (viewport) lastContentHeight = viewport.scrollHeight
      if (!saved || saved.bottom) {
        // The landing is gated too: the reader meets the transcript once, already at the end.
        restorePlaced = false
        restorePlacedAt = performance.now()
        restoreLocal = false
        restoreLanding = true
        placedAnchor = undefined
        setGate({ pending: true, settled: false })
        armRestoreDeadline()
        startLanding()
        revealTop = viewport?.scrollTop ?? 0
        scheduleReveal()
        return
      }
      // A remembered mid-transcript row is the reader's own intent: the host releases follow and restores it, so this
      // activation does not owe a landing.
      dependencies.follow.dispatch({ type: "landing.cancel" })
      current()?.onRestore?.()
      beginRestore(saved)
    })
  }

  // --- observation -----------------------------------------------------------------------------------------------
  /**
   * Streamed text and disclosures grow the rows without changing the message list identity, so follow the observed
   * layout instead of the list.
   */
  const observeContent = () => {
    if (!viewport) return
    const root = viewport
    const observer = new ResizeObserver(() => {
      if (!viewport || viewport !== root) return
      const height = viewport.scrollHeight
      const delta = height - lastContentHeight
      lastContentHeight = height

      // Before a placement, height changes are the transcript still settling. Hand them to the page as re-measure
      // retries under the same gate that owns the visible offset.
      if (gate.pending && !restorePlaced && !restoreLanding) setGate({ tick: gate.tick + 1 })

      // The gate: nothing may pull the rows while the activation is still deciding its landing.
      if (gate.pending) {
        if (restoreLanding) {
          if (following()) stickToEnd()
          scheduleReveal()
          return
        }
        if (restorePlaced) {
          const anchored = dependencies.follow.peek()
          if (anchored.type === "anchored") correctPlacedAnchor(anchored.anchor.key)
        }
        return
      }
      const state = dependencies.follow.peek()
      // The landing's anchor outlives the gate: a row that measures a different height later, above the placed one,
      // would otherwise drag the reader's place along with it.
      if (state.type === "anchored") {
        correctPlacedAnchor(state.anchor.key)
        return
      }
      // A press pauses the landing: the rows must hold still between pointerdown and pointerup.
      if (state.type !== "landing" && state.gesture === "pointer") return
      // Small back-and-forth changes are renderer noise. A large shrink, such as a thinking block collapsing when it
      // finishes, still follows, or the reader is left above the fold looking at content that just disappeared.
      if (delta <= 0 && delta > -200) return
      if (following()) {
        stickToEnd()
        // A landing settles on its first write, whether it came from the activation frame or from here.
        if (dependencies.follow.peek().type === "landing") settleLanding()
      }
    })
    contentObserver = observer
    // Rows remount on activation and on every page-in, and the resize observer keeps no reference to replaced
    // children: a child-list watcher re-syncs the observed set, or growth after a remount reports to nobody. The sync
    // is incremental: disconnecting and re-observing the whole list drops the entries the browser already collected.
    const observed = new Set<Element>()
    const syncObserved = () => {
      const next = new Set(Array.from(root.children))
      for (const node of Array.from(observed)) {
        if (next.has(node)) continue
        observed.delete(node)
        contentObserver?.unobserve(node)
      }
      for (const node of next) {
        if (observed.has(node)) continue
        observed.add(node)
        contentObserver?.observe(node)
      }
    }
    syncObserved()
    contentWatcher = new MutationObserver(() => {
      syncObserved()
      // Rows a page-in mounts are nested children: no viewport-direct child list changes, and no measured box changes
      // size, so a subtree mutation callback runs pre-paint and holds the anchor row in the frame that moved it.
      const anchored = dependencies.follow.peek()
      if (placedAnchor && anchored.type === "anchored") correctPlacedAnchor(anchored.anchor.key)
    })
    contentWatcher.observe(root, { childList: true, subtree: true })
  }

  // --- viewport --------------------------------------------------------------------------------------------------
  const attachViewport = (element: HTMLDivElement) => {
    if (disposed || viewport === element) return
    viewport = element
    lastContentHeight = element.scrollHeight
    lastScrollTop = element.scrollTop
    lastMaxScroll = element.scrollHeight - element.clientHeight
    element.style.setProperty("--session-timeline-inset", `${current()?.bottomInset ?? 0}px`)
    current()?.setScrollRef(element)
    applyAnchoring()
    observeContent()
    // The rows are laid out from the next frame.
    if (animationFrame !== undefined) cancelAnimationFrame(animationFrame)
    animationFrame = requestAnimationFrame(() => {
      animationFrame = undefined
      if (disposed || !viewport) return
      // No remembered position, or the reader left at the end: land on the newest message at once.
      if (following()) landOnEnd()
    })
  }

  // --- the surface the component renders through ------------------------------------------------------------------
  return {
    get gate() {
      return gate
    },
    attachViewport,
    jumpToLatest,
    /** Publishes the render's props. Called during render, so nothing here may write state or measure. */
    sync(next: AnswerTimelineProps) {
      const previous = props
      props = next
      if (previous && previous.positionKey !== next.positionKey) holdPosition = false
      const count = next.messages.length
      if (previous && previous.messages.length !== count) lastRowsChange = performance.now()
    },
    /** Writes that must follow a commit: the inset, the anchoring rule and the reveal/scroller handles. */
    commit() {
      if (disposed) return
      if (viewport) viewport.style.setProperty("--session-timeline-inset", `${current()?.bottomInset ?? 0}px`)
      applyAnchoring()
    },
    registerHandles() {
      const input = current()
      if (!input) return
      input.setRevealMessage?.(reveal)
      input.setRevealPart?.(revealTarget)
      input.setScrollToEnd?.(() => {
        // While the gate is up the activation owns the position; a dock resize must not fight it.
        if (gate.pending) return
        dependencies.follow.dispatch({ type: "follow" })
        stickToEnd()
      })
      input.setPage?.((direction) => {
        if (!viewport) return
        // A page key is the reader's own move: it ends any landing the activation still owed and detaches before the
        // scroll lands.
        dependencies.follow.dispatch({ type: "landing.cancel" })
        dependencies.follow.dispatch({
          type: "scroll.intent",
          upward: direction < 0,
          overflow: viewport.scrollHeight - viewport.clientHeight > MIN_OVERFLOW,
        })
        viewport.scrollBy({ top: direction * viewport.clientHeight * 0.9 })
      })
    },
    setPageReveal(revealPage: ((id: string, partID?: string) => boolean) | undefined) {
      pageReveal = revealPage
    },
    onScroll(element: HTMLDivElement) {
      const input = current()
      input?.onUserScroll()
      if (!viewport) return
      const top = viewport.scrollTop
      const max = viewport.scrollHeight - viewport.clientHeight
      // Under the gate the follow machine must not react: the offsets moving are the activation's own writes.
      if (gate.pending) {
        lastScrollTop = top
        lastMaxScroll = max
        input?.onContentResize()
        input?.onHistoryScroll()
        return
      }
      dependencies.follow.dispatch({
        type: "scroll",
        scrollTop: top,
        previousTop: lastScrollTop,
        maxScroll: max,
        previousMaxScroll: lastMaxScroll,
      })
      lastScrollTop = top
      lastMaxScroll = max
      scheduleSettled()
      input?.onContentResize()
      input?.onHistoryScroll()
    },
    onWheel(deltaY: number) {
      if (!viewport) return
      holdPosition = false
      dependencies.follow.dispatch({
        type: "scroll.intent",
        upward: deltaY < 0,
        overflow: viewport.scrollHeight - viewport.clientHeight > MIN_OVERFLOW,
      })
    },
    onTouchStart(target: EventTarget | null) {
      holdPosition = false
      const element = target instanceof Element ? target : undefined
      const nested = element?.closest("[data-scrollable]")
      dependencies.follow.dispatch({ type: "touch.start", nested: !!nested && nested !== viewport })
    },
    onTouchMove() {
      if (!viewport) return
      holdPosition = false
      dependencies.follow.dispatch({
        type: "touch.drag",
        overflow: viewport.scrollHeight - viewport.clientHeight > MIN_OVERFLOW,
      })
    },
    onTouchEnd() {
      dependencies.follow.dispatch({ type: "touch.end", scrolling: false })
    },
    onPointerDown() {
      holdPosition = false
      dependencies.follow.dispatch({ type: "pointer.down" })
    },
    onPointerUp() {
      dependencies.follow.dispatch({ type: "pointer.up" })
    },
    /** The page placed the remembered row; the host holds its screen position from here. */
    onRestorePlaced(target: { key: string; offset: number }) {
      restorePlaced = true
      restorePlacedAt = performance.now()
      revealTop = viewport?.scrollTop ?? 0
      // The reader is back at a remembered mid position, not at the newest content. The machine may still carry
      // following from before the switch, and the gate hides the scroll events that would correct it: anchor now, or
      // the first growth after the reveal would stickToEnd on stale intent.
      dependencies.follow.dispatch({ type: "anchor", anchor: { key: target.key } })
      // Record the row's top edge as the placement write left it; the observer frames correct back to it.
      const row = viewport?.querySelector<HTMLElement>(`[data-answer-key="${CSS.escape(target.key)}"]`)
      placedAnchor =
        row && viewport ? { top: row.getBoundingClientRect().top - viewport.getBoundingClientRect().top } : undefined
      finishRestore()
    },
    restoreMissed,
    rememberPosition,
    activate,
    dispose() {
      disposed = true
      if (animationFrame !== undefined) cancelAnimationFrame(animationFrame)
      for (const timer of [saveTimer, scrollSettleTimer, landingTimer, settleTimer, gateTimer, revealTimer, restoreTimer])
        if (timer !== undefined) clearTimeout(timer)
      saveTimer = undefined
      scrollSettleTimer = undefined
      landingTimer = undefined
      settleTimer = undefined
      gateTimer = undefined
      revealTimer = undefined
      restoreTimer = undefined
      abortSeek()
      contentObserver?.disconnect()
      contentWatcher?.disconnect()
      flushPosition()
      const input = props
      input?.setScrollRef(undefined)
      input?.setRevealMessage?.(() => {})
      input?.setRevealPart?.(() => false)
    },
  }
}

type TimelineRuntime = ReturnType<typeof createTimelineRuntime>

/** The conversation column: the session header, the answer area, and the composer's bottom lane. */
export function AnswerTimeline(props: AnswerTimelineProps) {
  const language = useLanguage()
  const links = usePluginHost().links
  const attachment = usePluginAttachment()
  const data = useData()
  const [gate, setGate] = useState<GateState>(CLOSED_GATE)
  const [thumbContainer, setThumbContainer] = useState<HTMLDivElement | undefined>(undefined)

  // The runtime is created once and mutated in place; a new one would reset every offset the browser owns.
  const runtimeRef = useRef<TimelineRuntime | undefined>(undefined)
  if (!runtimeRef.current) runtimeRef.current = createTimelineRuntime(setGate, { follow: props.follow, data })
  const runtime = runtimeRef.current
  // The props this render carries, readable from the handlers registered once below.
  runtime.sync(props)

  useEffect(() => {
    runtime.commit()
  })

  useEffect(() => {
    runtime.registerHandles()
    return () => runtime.dispose()
    // The runtime outlives every render, so the handles it registers are the only thing to re-bind, and the cleanup
    // belongs to the mount that owns it.
  }, [])

  const active = props.active !== false
  useEffect(() => {
    if (!active) return
    runtime.activate()
  }, [active])

  const follow = props.follow
  useEffect(() => {
    // The anchoring rule follows the gate, the follow intent and the anchor; each is read from the machine itself.
    runtime.commit()
  })

  const styles = useMemo<CSSProperties>(
    () => ({ "--sticky-accordion-top": props.showHeader ? "var(--session-header-height, 48px)" : "0px" }) as CSSProperties,
    [props.showHeader],
  )

  return (
    /* The timeline paints its own canvas because the dark replica sets `session-panel` transparent, and it has to take
       the shell's canvas variable rather than a literal: the canvas is `#141414` in dark but `#ffffff` in light, so a
       hardcoded dark grey turned the whole answer column black under the light scheme, with the answer's own near-black
       ink on top of it. Outside the replica shell (web, stories) the variable is absent and the design system's canvas
       stands in. */
    <div
      data-slot="answer-timeline"
      className="relative h-full w-full min-w-0"
      style={{ background: "var(--color-main, var(--v2-background-bg-base))" }}
    >
      <ScrollView
        data-slot="session-timeline-scroll"
        data-restore-pending={gate.pending ? "true" : undefined}
        data-restore-reveal={gate.reveal ? "true" : undefined}
        viewportRef={runtime.attachViewport}
        thumbContainer={thumbContainer}
        onScroll={(event) => runtime.onScroll(event.currentTarget)}
        onWheel={(event) => runtime.onWheel(event.deltaY)}
        onTouchStart={(event) => runtime.onTouchStart(event.target)}
        onTouchMove={() => runtime.onTouchMove()}
        onTouchEnd={() => runtime.onTouchEnd()}
        onPointerDown={() => runtime.onPointerDown()}
        onPointerUp={() => runtime.onPointerUp()}
        onPointerCancel={() => runtime.onPointerUp()}
        className="relative h-full w-full min-w-0"
        style={styles}
      >
        {props.showHeader ? props.header : <div aria-hidden="true" className="h-4 md:hidden" />}
        <AnswerPage
          messages={props.messages}
          pendingInputIDs={props.pendingInputIDs}
          sessionID={props.sessionID}
          actions={props.actions}
          view={props.view}
          collapseTiming={props.collapseTiming}
          foldedReplies={props.foldedReplies}
          following={follow.following}
          active={() => active}
          restore={() => {
            const saved = readPosition(props.positionKey)
            return saved?.bottom ? undefined : saved
          }}
          restorePending={() => gateway(runtime).pending}
          restoreSeeking={() => gateway(runtime).seeking}
          restoreSettled={() => gateway(runtime).settled}
          restoreTick={() => gateway(runtime).tick}
          onRestorePlaced={(target) => runtime.onRestorePlaced(target)}
          onRestoreMiss={() => runtime.restoreMissed()}
          onPositionChange={(position) => runtime.rememberPosition(position)}
          setReveal={(next) => runtime.setPageReveal(next)}
          onOpenFile={(path) =>
            links.open({ href: path, exact: true, background: true, session: attachment.current })
          }
        />
        <div data-timeline-row="bottom-spacer" className="w-full">
          {props.activity}
        </div>
        <div
          aria-hidden="true"
          data-timeline-inset
          className="shrink-0"
          style={{ height: `${props.bottomInset}px` }}
        />
      </ScrollView>
      <div
        ref={(element) => {
          if (element) setThumbContainer(element)
        }}
        data-slot="session-timeline-visible"
        className="pointer-events-none absolute inset-x-0 top-0"
        style={{ bottom: `${props.bottomInset}px` }}
      />
      {!follow.following() && (
        <button
          type="button"
          data-slot="answer-to-bottom"
          aria-label={language.t("session.messages.jumpToLatest")}
          className="absolute left-1/2 z-[8] flex size-7 -translate-x-1/2 items-center justify-center rounded-full transition-opacity hover:opacity-90 active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-v2-border-border-focus"
          style={{
            bottom: `${props.bottomInset + 16}px`,
            backgroundColor: "var(--v2-background-bg-base)",
            color: "var(--v2-text-text-base)",
            boxShadow: "var(--v2-elevation-raised)",
          }}
          onClick={() => runtime.jumpToLatest()}
        >
          <Icon aria-hidden="true" name="arrow-down" size="small" />
        </button>
      )}
    </div>
  )
}

/** The gate the runtime reports, read by the accessors the page calls between renders. */
const gateway = (runtime: TimelineRuntime) => runtime.gate
