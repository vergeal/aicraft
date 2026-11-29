/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"

export type FindHost = {
  element: () => HTMLElement | undefined
  open: () => void
  close: () => void
  next: (dir: 1 | -1) => void
  isOpen: () => boolean
}

const hosts = new Set<FindHost>()
let target: FindHost | undefined
let current: FindHost | undefined
let installed = false

function isEditable(node: unknown): boolean {
  if (!(node instanceof HTMLElement)) return false
  if (node.closest("[data-prevent-autofocus]")) return true
  if (node.isContentEditable) return true
  return /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(node.tagName)
}
function hostForNode(node: unknown) {
  if (!(node instanceof Node)) return
  for (const host of hosts) {
    const el = host.element()
    if (el && el.isConnected && el.contains(node)) return host
  }
}
function installShortcuts() {
  if (installed) return
  if (typeof window === "undefined") return
  installed = true
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.defaultPrevented) return
      if (isEditable(event.target)) return
      const mod = event.metaKey || event.ctrlKey
      if (!mod) return
      const key = event.key.toLowerCase()
      if (key === "g") {
        const host = current
        if (!host || !host.isOpen()) return
        event.preventDefault()
        event.stopPropagation()
        host.next(event.shiftKey ? -1 : 1)
        return
      }
      if (key !== "f") return
      const active = current
      if (active && active.isOpen()) {
        event.preventDefault()
        event.stopPropagation()
        active.open()
        return
      }
      const host = hostForNode(document.activeElement) ?? hostForNode(event.target) ?? target ?? Array.from(hosts)[0]
      if (!host) return
      event.preventDefault()
      event.stopPropagation()
      host.open()
    },
    {
      capture: true,
    },
  )
}
function clearHighlightFind() {
  const api = (
    globalThis as {
      CSS?: {
        highlights?: {
          delete: (name: string) => void
        }
      }
    }
  ).CSS?.highlights
  if (!api) return
  api.delete("aicraft-find")
  api.delete("aicraft-find-current")
}
function supportsHighlights() {
  const g = globalThis as unknown as {
    CSS?: {
      highlights?: unknown
    }
    Highlight?: unknown
  }
  return typeof g.Highlight === "function" && g.CSS?.highlights != null
}
function scrollParent(el: HTMLElement): HTMLElement | undefined {
  let parent = el.parentElement
  while (parent) {
    const style = getComputedStyle(parent)
    if (style.overflowY === "auto" || style.overflowY === "scroll") return parent
    parent = parent.parentElement
  }
}

type FindState = {
  open: boolean
  query: string
  index: number
  count: number
  pos: {
    top: number
    right: number
  }
}

export type FileFindOptions = {
  wrapper: () => HTMLElement | undefined
  overlay: () => HTMLDivElement | undefined
  getRoot: () => ShadowRoot | undefined
}

/**
 * The file viewer's find bar: the query, the match it is on, where the bar sits, and the highlight overlay drawn over
 * the viewer's own DOM.
 *
 * The viewer is imperative (Pierre owns its rows), so the matches live in a ref and only the numbers the bar renders
 * sit in React state. The state ref is updated before `setState`, so a call that reads it back in the same tick — a
 * keystroke that sets the query and scans for it — sees the new value.
 */
export function useFileFind(opts: FileFindOptions) {
  const [state, setState] = useState<FindState>(() => ({
    open: false,
    query: "",
    index: 0,
    count: 0,
    pos: {
      top: 8,
      right: 8,
    },
  }))
  const stateRef = useRef(state)
  const update = (patch: Partial<FindState>) => {
    stateRef.current = { ...stateRef.current, ...patch }
    setState(stateRef.current)
  }
  const [overlayScroll, setOverlayScroll] = useState<HTMLElement[]>([])
  const overlayScrollRef = useRef(overlayScroll)
  const setScroll = (next: HTMLElement[]) => {
    overlayScrollRef.current = next
    setOverlayScroll(next)
  }
  const optionsRef = useRef(opts)
  optionsRef.current = opts
  const input = useRef<HTMLInputElement | undefined>(undefined)
  const overlayFrame = useRef<number | undefined>(undefined)
  const mode = useRef<"highlights" | "overlay">("overlay")
  const hits = useRef<Range[]>([])

  const clearOverlay = () => {
    const el = optionsRef.current.overlay()
    if (!el) return
    if (overlayFrame.current !== undefined) {
      cancelAnimationFrame(overlayFrame.current)
      overlayFrame.current = undefined
    }
    el.innerHTML = ""
  }
  const renderOverlay = () => {
    if (mode.current !== "overlay") {
      clearOverlay()
      return
    }
    const wrapper = optionsRef.current.wrapper()
    const overlay = optionsRef.current.overlay()
    if (!wrapper || !overlay) return
    clearOverlay()
    if (hits.current.length === 0) return
    const base = wrapper.getBoundingClientRect()
    const currentIndex = stateRef.current.index
    const frag = document.createDocumentFragment()
    for (let i = 0; i < hits.current.length; i++) {
      const range = hits.current[i]!
      const active = i === currentIndex
      for (const rect of Array.from(range.getClientRects())) {
        if (!rect.width || !rect.height) continue
        const mark = document.createElement("div")
        mark.style.position = "absolute"
        mark.style.left = `${Math.round(rect.left - base.left)}px`
        mark.style.top = `${Math.round(rect.top - base.top)}px`
        mark.style.width = `${Math.round(rect.width)}px`
        mark.style.height = `${Math.round(rect.height)}px`
        mark.style.borderRadius = "2px"
        mark.style.backgroundColor = active ? "var(--surface-warning-strong)" : "var(--surface-warning-base)"
        mark.style.opacity = active ? "0.55" : "0.35"
        if (active) mark.style.boxShadow = "inset 0 0 0 1px var(--v2-state-border-warning)"
        frag.appendChild(mark)
      }
    }
    overlay.appendChild(frag)
  }
  const scheduleOverlay = () => {
    if (mode.current !== "overlay") return
    if (!stateRef.current.open) return
    if (overlayFrame.current !== undefined) return
    overlayFrame.current = requestAnimationFrame(() => {
      overlayFrame.current = undefined
      renderOverlay()
    })
  }
  const clearOverlayScroll = () => {
    if (overlayScrollRef.current.length === 0) return
    setScroll([])
  }
  const syncOverlayScroll = () => {
    if (mode.current !== "overlay") return
    const root = optionsRef.current.getRoot()
    const next = root
      ? Array.from(root.querySelectorAll("[data-code]")).filter(
          (node): node is HTMLElement => node instanceof HTMLElement,
        )
      : []
    const mounted = overlayScrollRef.current
    if (next.length === mounted.length && next.every((el, i) => el === mounted[i])) return
    setScroll(next)
  }
  const clearFind = () => {
    clearHighlightFind()
    clearOverlay()
    clearOverlayScroll()
    hits.current = []
    update({ count: 0, index: 0 })
  }
  const positionBar = () => {
    if (typeof window === "undefined") return
    const wrapper = optionsRef.current.wrapper()
    if (!wrapper) return
    const root = scrollParent(wrapper) ?? wrapper
    const rect = root.getBoundingClientRect()
    const title = parseFloat(getComputedStyle(root).getPropertyValue("--session-title-height"))
    const header = Number.isNaN(title) ? 0 : title
    update({
      pos: {
        top: Math.round(rect.top) + header - 4,
        right: Math.round(window.innerWidth - rect.right) + 8,
      },
    })
  }
  const scan = (root: ShadowRoot, value: string) => {
    const needle = value.toLowerCase()
    const ranges: Range[] = []
    const cols = Array.from(root.querySelectorAll("[data-content] [data-line], [data-column-content]")).filter(
      (node): node is HTMLElement => node instanceof HTMLElement,
    )
    for (const col of cols) {
      const text = col.textContent
      if (!text) continue
      const hay = text.toLowerCase()
      let at = hay.indexOf(needle)
      if (at === -1) continue
      const nodes: Text[] = []
      const ends: number[] = []
      const walker = document.createTreeWalker(col, NodeFilter.SHOW_TEXT)
      let node = walker.nextNode()
      let pos = 0
      while (node) {
        if (node instanceof Text) {
          pos += node.data.length
          nodes.push(node)
          ends.push(pos)
        }
        node = walker.nextNode()
      }
      if (nodes.length === 0) continue
      const locate = (offset: number) => {
        let lo = 0
        let hi = ends.length - 1
        while (lo < hi) {
          const mid = (lo + hi) >> 1
          if (ends[mid]! >= offset) hi = mid
          else lo = mid + 1
        }
        const prev = lo === 0 ? 0 : ends[lo - 1]!
        return {
          node: nodes[lo]!,
          offset: offset - prev,
        }
      }
      while (at !== -1) {
        const start = locate(at)
        const end = locate(at + value.length)
        const range = document.createRange()
        range.setStart(start.node, start.offset)
        range.setEnd(end.node, end.offset)
        ranges.push(range)
        at = hay.indexOf(needle, at + value.length)
      }
    }
    return ranges
  }
  const scrollToRange = (range: Range) => {
    const start = range.startContainer
    const el = start instanceof Element ? start : start.parentElement
    el?.scrollIntoView({
      block: "center",
      inline: "center",
    })
  }
  const setHighlights = (ranges: Range[], currentIndex: number) => {
    const root = globalThis as unknown as {
      CSS?: {
        highlights?: {
          delete: (name: string) => void
          set: (name: string, value: unknown) => void
        }
      }
      Highlight?: new (...ranges: Range[]) => unknown
    }
    const api = root.CSS?.highlights
    const Highlight = root.Highlight
    if (!api || typeof Highlight !== "function") return false
    api.delete("aicraft-find")
    api.delete("aicraft-find-current")
    const active = ranges[currentIndex]
    if (active) api.set("aicraft-find-current", new Highlight(active))
    const rest = ranges.filter((_, i) => i !== currentIndex)
    if (rest.length > 0) api.set("aicraft-find", new Highlight(...rest))
    return true
  }
  const apply = (args?: { reset?: boolean; scroll?: boolean }) => {
    const state = stateRef.current
    if (!state.open) return
    const value = state.query.trim()
    if (!value) {
      clearFind()
      return
    }
    const root = optionsRef.current.getRoot()
    if (!root) return
    mode.current = supportsHighlights() ? "highlights" : "overlay"
    const ranges = scan(root, value)
    const total = ranges.length
    const desired = args?.reset ? 0 : state.index
    const currentIndex = total ? Math.min(desired, total - 1) : 0
    hits.current = ranges
    update({ count: total, index: currentIndex })
    const active = ranges[currentIndex]
    if (mode.current === "highlights") {
      clearOverlay()
      clearOverlayScroll()
      if (!setHighlights(ranges, currentIndex)) {
        mode.current = "overlay"
        clearHighlightFind()
        syncOverlayScroll()
        scheduleOverlay()
      }
      if (args?.scroll && active) scrollToRange(active)
      return
    }
    clearHighlightFind()
    syncOverlayScroll()
    if (args?.scroll && active) scrollToRange(active)
    scheduleOverlay()
  }
  const close = () => {
    update({ open: false, query: "" })
    clearFind()
    if (current === host.current) current = undefined
  }
  const focus = () => {
    const self = host.current
    if (current && current !== self) current.close()
    current = self
    target = self
    if (!stateRef.current.open) update({ open: true })
    requestAnimationFrame(() => {
      apply({
        scroll: true,
      })
      input.current?.focus()
      input.current?.select()
    })
  }
  const next = (dir: 1 | -1) => {
    const state = stateRef.current
    if (!state.open) return
    const total = state.count
    if (total <= 0) return
    const currentIndex = (state.index + dir + total) % total
    update({ index: currentIndex })
    const active = hits.current[currentIndex]
    if (!active) return
    if (mode.current === "highlights") {
      if (!setHighlights(hits.current, currentIndex)) {
        mode.current = "overlay"
        apply({
          reset: true,
          scroll: true,
        })
        return
      }
      scrollToRange(active)
      return
    }
    clearHighlightFind()
    syncOverlayScroll()
    scrollToRange(active)
    scheduleOverlay()
  }

  // Every entry point the keyboard shortcuts and the bar call, so a listener installed once still reaches this render's
  // closures.
  const host = useRef<FindHost>(undefined)
  if (host.current === undefined) {
    host.current = {
      element: () => optionsRef.current.wrapper(),
      isOpen: () => stateRef.current.open,
      next: (dir) => latest.current.next(dir),
      open: () => latest.current.focus(),
      close: () => latest.current.close(),
    }
  }
  const latest = useRef({ next, focus, close, apply, scheduleOverlay, positionBar, clearOverlay, clearOverlayScroll })
  latest.current = { next, focus, close, apply, scheduleOverlay, positionBar, clearOverlay, clearOverlayScroll }

  // A match marker scrolls with its code block, so the overlay is redrawn when one of those scrolls.
  useEffect(() => {
    const redraw = () => latest.current.scheduleOverlay()
    for (const el of overlayScroll) el.addEventListener("scroll", redraw, { passive: true })
    return () => {
      for (const el of overlayScroll) el.removeEventListener("scroll", redraw)
    }
  }, [overlayScroll])

  useEffect(() => {
    const self = host.current!
    mode.current = supportsHighlights() ? "highlights" : "overlay"
    installShortcuts()
    hosts.add(self)
    if (!target) target = self
    return () => {
      hosts.delete(self)
      if (current === self) {
        current = undefined
        clearHighlightFind()
      }
      if (target === self) target = undefined
    }
  }, [])

  // While the bar is open it follows the viewer's box: the window resizing, or the scroll container reflowing.
  const isOpen = state.open
  useEffect(() => {
    if (!isOpen) return
    const update = () => latest.current.positionBar()
    requestAnimationFrame(update)
    window.addEventListener("resize", update, { passive: true })
    const wrapper = optionsRef.current.wrapper()
    const root = wrapper ? (scrollParent(wrapper) ?? wrapper) : undefined
    const observer = root ? new ResizeObserver(() => update()) : undefined
    if (root) observer!.observe(root)
    return () => {
      window.removeEventListener("resize", update)
      observer?.disconnect()
    }
  }, [isOpen])

  useEffect(() => {
    return () => {
      const pending = latest.current
      if (overlayFrame.current !== undefined) cancelAnimationFrame(overlayFrame.current)
      pending.clearOverlay()
      pending.clearOverlayScroll()
      if (current === host.current) {
        current = undefined
        clearHighlightFind()
      }
    }
  }, [])

  return {
    open: state.open,
    query: state.query,
    count: state.count,
    index: state.index,
    pos: state.pos,
    setInput: (el: HTMLInputElement | null) => {
      input.current = el ?? undefined
    },
    setQuery: (value: string) => {
      update({ query: value, index: 0 })
      apply({
        reset: true,
        scroll: true,
      })
    },
    focus,
    close,
    next,
    refresh: (args?: { reset?: boolean; scroll?: boolean }) => apply(args),
    onPointerDown: () => {
      target = host.current
      optionsRef.current.wrapper()?.focus({
        preventScroll: true,
      })
    },
    onFocus: () => {
      target = host.current
    },
    onInputKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        close()
        return
      }
      if (event.key !== "Enter") return
      event.preventDefault()
      next(event.shiftKey ? -1 : 1)
    },
  }
}
