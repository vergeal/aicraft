/** @jsxImportSource react */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Accessor } from "@aicraft/ui/react"
import type { HomeSessionGroup } from "./sessions/controller"

const HEADER_STICKY_TOP = 12
const HEADER_TEXT_HEIGHT = 16
const HEADER_FADE_DISTANCE = 16

/**
 * A DOM node a child hands up through a ref, and the callback that receives it.
 *
 * The callback keeps one identity for the lifetime of the component: React calls
 * a ref again with `null` whenever the callback it was given last commit is not
 * the one it renders now, so a fresh arrow per render detached the node, wrote
 * `undefined` into state and re-rendered forever. The guard also keeps a detach
 * that changes nothing from scheduling a render.
 */
function useElementSlot<T extends Element>() {
  const [element, setElement] = useState<T | undefined>(undefined)
  const current = useRef<T | undefined>(undefined)
  const attach = useCallback((next: T | null) => {
    const value = next ?? undefined
    if (current.current === value) return
    current.current = value
    setElement(value)
  }, [])
  return [element, attach] as const
}

/**
 * The home screen's scroll state: the thumb track and hover target the scroll
 * views measure against, and the opacity of the sticky group titles.
 *
 * Everything a child holds (a ref callback, an event handler) is a stable
 * function, and reads the latest group list through a ref. A controller rebuilt
 * per render with fresh closures is what made the old one loop.
 */
export function createHomeScrollController(groups: Accessor<HomeSessionGroup[]>) {
  const groupsRef = useRef(groups)
  groupsRef.current = groups

  const [thumbTrack, attachThumbTrack] = useElementSlot<HTMLDivElement>()
  const [hoverTarget, attachHoverTarget] = useElementSlot<HTMLElement>()

  // The value is read through `opacityRef`; this state exists only to re-render
  // the list when a title's opacity actually changed.
  const [, setTitleOpacity] = useState<Partial<Record<HomeSessionGroup["id"], number>>>({})
  const opacityRef = useRef<Partial<Record<HomeSessionGroup["id"], number>>>({})

  const live = useRef({
    headerRefs: new Map<HomeSessionGroup["id"], HTMLDivElement>(),
    headerOffsets: new Map<HomeSessionGroup["id"], number>(),
    viewport: undefined as HTMLDivElement | undefined,
    content: undefined as HTMLDivElement | undefined,
    positionFrame: undefined as number | undefined,
    resizeObserver: undefined as ResizeObserver | undefined,
    stickyTop: HEADER_STICKY_TOP,
  })

  // Scrolling fires this on every frame; a group whose title did not fade has to
  // keep its previous number or the list re-renders at scroll frequency.
  const commitOpacity = useCallback((next: Partial<Record<HomeSessionGroup["id"], number>>) => {
    const previous = opacityRef.current
    const keys = Object.keys(next) as HomeSessionGroup["id"][]
    const unchanged =
      keys.length === Object.keys(previous).length && keys.every((id) => previous[id] === next[id])
    if (unchanged) return
    opacityRef.current = next
    setTitleOpacity(next)
  }, [])

  const update = useCallback(
    (scrollTop: number) => {
      const items = groupsRef.current()
      const current = live.current
      const next: Partial<Record<HomeSessionGroup["id"], number>> = {}
      items.forEach((group, index) => {
        const following = items
          .slice(index + 1)
          .map((item) => current.headerOffsets.get(item.id))
          .find((offset) => offset !== undefined)
        const fadeEnd = current.stickyTop + HEADER_TEXT_HEIGHT
        const nextTop = following === undefined ? undefined : following - scrollTop
        const opacity =
          nextTop === undefined ? 1 : Math.max(0, Math.min(1, (nextTop - fadeEnd) / HEADER_FADE_DISTANCE))
        next[group.id] = Math.round(opacity * 1000) / 1000
      })
      commitOpacity(next)
    },
    [commitOpacity],
  )

  const updatePositionCache = useCallback(() => {
    const current = live.current
    const viewport = current.viewport
    if (!viewport) return
    const items = groupsRef.current()
    const header = items.map((group) => current.headerRefs.get(group.id)).find((element) => element !== undefined)
    if (header && typeof getComputedStyle === "function") {
      const top = Number.parseFloat(getComputedStyle(header).top)
      if (Number.isFinite(top)) current.stickyTop = top
    }
    items.forEach((group) => {
      const element = current.headerRefs.get(group.id)
      if (element) current.headerOffsets.set(group.id, element.offsetTop)
    })
    update(viewport.scrollTop)
  }, [update])

  const queuePositionUpdate = useCallback(() => {
    if (typeof requestAnimationFrame === "undefined") {
      updatePositionCache()
      return
    }
    const current = live.current
    if (current.positionFrame !== undefined) return
    current.positionFrame = requestAnimationFrame(() => {
      current.positionFrame = undefined
      updatePositionCache()
    })
  }, [updatePositionCache])

  const bindResizeObserver = useCallback(() => {
    const current = live.current
    current.resizeObserver?.disconnect()
    if (typeof ResizeObserver === "undefined") return
    current.resizeObserver = new ResizeObserver(queuePositionUpdate)
    if (current.viewport) current.resizeObserver.observe(current.viewport)
    if (current.content) current.resizeObserver.observe(current.content)
  }, [queuePositionUpdate])

  const setViewport = useCallback(
    (element: HTMLDivElement | null) => {
      live.current.viewport = element ?? undefined
      bindResizeObserver()
      queuePositionUpdate()
    },
    [bindResizeObserver, queuePositionUpdate],
  )

  const setContent = useCallback(
    (element: HTMLDivElement | null) => {
      live.current.content = element ?? undefined
      bindResizeObserver()
      queuePositionUpdate()
    },
    [bindResizeObserver, queuePositionUpdate],
  )

  const setHeader = useCallback(
    (id: HomeSessionGroup["id"], element: HTMLDivElement | null) => {
      if (element) live.current.headerRefs.set(id, element)
      else live.current.headerRefs.delete(id)
      queuePositionUpdate()
    },
    [queuePositionUpdate],
  )

  const containWheel = useCallback((event: WheelEvent) => {
    const viewport = live.current.viewport
    if (!viewport) return
    if (event.defaultPrevented || event.ctrlKey || !event.deltaY) return
    if (!(event.target instanceof Element)) return
    const scrollable = event.target.closest<HTMLElement>("[data-scrollable]")
    if (
      scrollable !== viewport &&
      scrollable &&
      (event.deltaY < 0 ? scrollable.scrollTop > 0 : scrollable.scrollTop < scrollable.scrollHeight - scrollable.clientHeight)
    )
      return
    event.preventDefault()
  }, [])

  const readOpacity = useCallback((id: HomeSessionGroup["id"]) => opacityRef.current[id] ?? 1, [])

  // A group that arrives after mount carries a header the previous pass never
  // measured, so the offsets are pruned to the current set and re-measured.
  const groupKey = groups()
    .map((group) => group.id)
    .join("\n")
  useEffect(() => {
    const current = live.current
    const ids = new Set(groupsRef.current().map((group) => group.id))
    current.headerRefs.forEach((_, id) => {
      if (!ids.has(id)) current.headerRefs.delete(id)
    })
    current.headerOffsets.forEach((_, id) => {
      if (!ids.has(id)) current.headerOffsets.delete(id)
    })
    if (ids.size === 0) {
      current.content = undefined
      bindResizeObserver()
    }
    queuePositionUpdate()
  }, [groupKey, bindResizeObserver, queuePositionUpdate])

  useEffect(() => {
    const current = live.current
    return () => {
      if (current.positionFrame !== undefined) cancelAnimationFrame(current.positionFrame)
      current.resizeObserver?.disconnect()
    }
  }, [])

  return useMemo(
    () => ({
      viewport: {
        thumbTrack,
        hoverTarget,
        setThumbTrack: attachThumbTrack,
        setHoverTarget: attachHoverTarget,
        setViewport,
        update,
        containWheel,
      },
      header: {
        setContent,
        setHeader,
        titleOpacity: readOpacity,
      },
    }),
    [
      thumbTrack,
      hoverTarget,
      attachThumbTrack,
      attachHoverTarget,
      setViewport,
      update,
      containWheel,
      setContent,
      setHeader,
      readOpacity,
    ],
  )
}

export type HomeScrollController = ReturnType<typeof createHomeScrollController>
