import { JSX, useEffect, useMemo, useState } from "react"
import { useResizeObserver } from "@aicraft/ui/react"
import { produce } from "immer"
import { useKeyed } from "@aicraft/aix/gui"
import { PreviewControls } from "@aicraft/ui/preview-controls"
import { DocumentSurface } from "@aicraft/ui/document-surface"
import { paper } from "./paper"
/** @jsxImportSource react */
/** Paints one page into `canvas` at `scale`; `signal` aborts once a newer paint replaces this one or the page leaves. */
export type PaintPage = (index: number, canvas: HTMLCanvasElement, scale: number, signal: AbortSignal) => Promise<void>

/** Content laid over one page while it is near the viewport, in page pixels times `scale`. */
export type PageOverlay = (input: { readonly index: number; readonly scale: number }) => JSX.Element

/** Scrolls the column so a point of a page shows near the top. */
export type ScrollToPage = (index: number, y: number) => void

/** A page's size and paper colour; a new object for a page is a changed page, which paints again. */
type PageSize = {
  readonly width: number
  readonly height: number
  readonly background?: string
}

/** Tells a page whether it is near the viewport. */
type Watch = (element: Element, change: (near: boolean) => void) => void

/** A scroll to a page whose row is not mounted yet, if one waits. */
type PendingScroll = {
  target:
    | {
        readonly index: number
        readonly y: number
      }
    | undefined
}

/** The observer every page shares, made once the first page mounts. */
type SharedObserver = {
  value: IntersectionObserver | undefined
}

/** The timer of the next slice of rows, and how many rows it mounts. */
type Growth = {
  timer: ReturnType<typeof setTimeout> | undefined
  slice: number
}

/** How long a resize has to settle before visible pages paint again at the new scale. */
const settleDelay = 150

/** The rows mounted with the column: enough to fill a tall screen with the first pages. */
const firstSlice = 6

/** How long mounting one later slice of rows should take, in milliseconds. */
const sliceBudget = 12

/** The most rows one slice mounts. */
const maxSlice = 200

/**
 * A column of pages that fit the pane's width. Only pages near the viewport hold a bitmap, an
 * overlay and the work that keeps them: a long document would otherwise keep hundreds of page-sized canvases in memory,
 * and mount the work for each at once.
 */
export function OfficePages(props: {
  pages: readonly PageSize[]
  paint: PaintPage
  label: (index: number) => string
  /** Laid over each page near the viewport, such as a text layer for selection, links and screen readers. */
  overlay?: PageOverlay
  /** The overlay carries the page's text, so screen readers read it as a page instead of an image. */
  text?: boolean
  /** Shown under each page, such as a slide's speaker notes. */
  footer?: (index: number) => JSX.Element
  /** Receives the column's scroll function once it mounts. */
  onScrollTo?: (scrollTo: ScrollToPage) => void
}) {
  const [view, setView] = useState(() => ({
    zoom: 1,
    gutter: 20,
  }))
  const [width, setWidth] = useState(0)
  // The width pages paint at: a resize repaints each visible page once it settles, while the CSS size follows at once.
  const [settled, setSettled] = useState(0)
  const [ratio, setRatio] = useState(window.devicePixelRatio || 1)
  // How many rows are mounted: the first slice at once, the rest a slice per task.
  const [mounted, setMounted] = useState(firstSlice)
  const shown = useMemo(() => props.pages.slice(0, mounted), [mounted])
  // A scroll to a page whose row is not mounted yet.
  const pending: PendingScroll = {
    target: undefined,
  }
  const pages: HTMLDivElement[] = []
  const watched = new Map<Element, (near: boolean) => void>()
  const observer: SharedObserver = {
    value: undefined,
  }
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const [column, setColumn] = useState<HTMLDivElement | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined
  // The inset's padding and the scrollport's width decide the page scale.
  useResizeObserver(
    () => [scroller],
    () => {
      if (!scroller || !column) return
      setView((view) =>
        produce(view, (draft) => {
          draft.gutter = Number.parseFloat(getComputedStyle(column).paddingInlineStart)
        }),
      )
      setWidth(scroller.clientWidth)
      clearTimeout(timer)
      if (settled === 0) return void setSettled(scroller.clientWidth)
      timer = setTimeout(() => setSettled(scroller.clientWidth), settleDelay)
    },
  )
  useEffect(() => {
    return () => {
      clearTimeout(timer)
      observer.value?.disconnect()
    }
  }, [])

  // Syncs with the display's pixel ratio, which changes when the window moves to another screen. A media query
  // matches one ratio, so each new ratio arms a new one.
  useKeyed(
    () => ratio,
    (value) => {
      const query = window.matchMedia(`(resolution: ${value}dppx)`)
      const change = () => setRatio(window.devicePixelRatio || 1)
      query.addEventListener("change", change)
      return () => query.removeEventListener("change", change)
    },
  )

  // Scrolls to a page once its row is mounted.
  const scrollTo: ScrollToPage = (index, y) => {
    const page = pages[index]
    const target = props.pages[index]
    if (!target) return
    if (!scroller || !page || index >= mounted)
      return void (pending.target = {
        index,
        y,
      })
    pending.target = undefined
    scroller.scrollTo({
      top: page.offsetTop + y * fit(width, target.width),
    })
  }
  useEffect(() => props.onScrollTo?.(scrollTo), [])

  // Mounts the rows a slice at a time, each slice sized to take about `sliceBudget`, so no one update builds hundreds
  // of them; rows only ever join below the ones mounted, so nothing on screen moves.
  useKeyed(
    () => props.pages.length,
    (total) => {
      const state: Growth = {
        timer: undefined,
        slice: firstSlice,
      }
      const grow = () => {
        if (mounted >= total) return
        const started = performance.now()
        const before = mounted
        setMounted(Math.min(total, before + state.slice))
        const each = (performance.now() - started) / (mounted - before)
        state.slice = Math.min(maxSlice, Math.max(1, Math.floor(sliceBudget / each)))
        if (pending.target && pending.target.index < mounted) scrollTo(pending.target.index, pending.target.y)
        state.timer = setTimeout(grow)
      }
      state.timer = setTimeout(grow)
      useEffect(() => {
        return () => clearTimeout(state.timer)
      }, [])
    },
  )

  // One observer for every page. It paints a viewport ahead in both directions, so scrolling rarely reaches a blank
  // page. The column clips its pages, so the margin applies to it: an observer of the window would only see what shows.
  const watch: Watch = (element, change) => {
    observer.value ??= new IntersectionObserver(
      (entries) => entries.forEach((entry) => watched.get(entry.target)?.(entry.isIntersecting)),
      {
        root: scroller,
        rootMargin: "100% 0px",
      },
    )
    watched.set(element, change)
    observer.value.observe(element)
    useEffect(() => {
      return () => {
        watched.delete(element)
        observer.value?.unobserve(element)
      }
    }, [])
  }
  const fit = (available: number, page: number) => Math.max(0, (available - view.gutter * 2) / page) * view.zoom
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={setScroller}
        data-slot="artifact-stage"
        data-document-surface-scrollport
        className="relative min-h-0 flex-1 overflow-auto"
        data-scrollable
      >
        <div
          ref={setColumn}
          data-document-surface-inset
          data-document-surface-column
          className="flex w-max min-w-full flex-col items-center gap-4 pb-18"
        >
          {/* Keyed by position: a replaced page keeps its row and canvas, and paints over its old bitmap. */}
          {shown.map((size, index) => (
            <div key={index} className="flex shrink-0 flex-col items-center gap-3">
              <OfficePage
                ref={(element) => {
                  if (element) pages[index] = element
                }}
                watch={watch}
                index={index}
                page={size}
                scale={fit(width, size.width)}
                rasterScale={fit(settled, size.width)}
                ratio={ratio}
                paint={props.paint}
                overlay={props.overlay}
                text={props.text ?? false}
                label={props.label(index)}
              />
              {props.footer?.(index)}
            </div>
          ))}
        </div>
      </div>
      <PreviewControls
        disabled={width === 0 || props.pages.length === 0}
        zoomInDisabled={view.zoom >= 2}
        zoomOutDisabled={view.zoom <= 0.25}
        onZoomIn={() =>
          setView((view) =>
            produce(view, (draft) => {
              draft.zoom = Math.min(2, view.zoom * 1.25)
            }),
          )
        }
        onZoomOut={() =>
          setView((view) =>
            produce(view, (draft) => {
              draft.zoom = Math.max(0.25, view.zoom / 1.25)
            }),
          )
        }
        onFit={() => {
          setView((view) =>
            produce(view, (draft) => {
              draft.zoom = 1
            }),
          )
          scroller?.scrollTo({
            left: 0,
          })
        }}
      />
    </div>
  )
}
function OfficePage(props: {
  ref: (element: HTMLDivElement | null) => void
  watch: Watch
  index: number
  page: PageSize
  scale: number
  rasterScale: number
  ratio: number
  paint: PaintPage
  overlay: PageOverlay | undefined
  text: boolean
  label: string
}) {
  const [visible, setVisible] = useState(false)
  let frame: HTMLDivElement | undefined
  let canvas: HTMLCanvasElement | undefined
  useEffect(() => {
    if (frame) props.watch(frame, setVisible)
  }, [])
  return (
    <DocumentSurface
      ref={(element) => {
        if (element) frame = element
        props.ref(element)
      }}
      role={props.text ? "group" : undefined}
      aria-label={props.text ? props.label : undefined}
      className="shrink-0 overflow-hidden"
      style={{
        width: `${props.page.width * props.scale}px`,
        height: `${props.page.height * props.scale}px`,
        // Paper keeps the document's own colour in every theme, as it would print.
        background: props.page.background ?? paper,
      }}
    >
      <canvas
        ref={(element) => {
          canvas = element ?? undefined
        }}
        role={props.text ? undefined : "img"}
        aria-label={props.text ? undefined : props.label}
        aria-hidden={props.text ? "true" : undefined}
        className="absolute inset-0 block size-full"
      />
      {visible && canvas && (
        <PageBitmap
          canvas={visible && canvas}
          index={props.index}
          page={props.page}
          scale={props.scale}
          rasterScale={props.rasterScale}
          ratio={props.ratio}
          paint={props.paint}
          overlay={props.overlay}
        />
      )}
    </DocumentSurface>
  )
}

/** What a page holds while it is near the viewport: its bitmap, kept at the page's scale, and its overlay. */
function PageBitmap(props: {
  canvas: HTMLCanvasElement
  index: number
  page: PageSize
  scale: number
  rasterScale: number
  ratio: number
  paint: PaintPage
  overlay: PageOverlay | undefined
}) {
  // The bitmap's size in device pixels: a new scale that rounds to the same size keeps the bitmap it has. A changed
  // page paints again, and its old bitmap shows until the new one replaces it.
  const raster = useMemo(
    () =>
      props.rasterScale > 0
        ? {
            scale: props.rasterScale,
            ratio: props.ratio,
            page: props.page,
          }
        : false,
    [],
  )

  // The page's one canvas, read once: the cleanup below runs after the `Show` above has let go of it.
  const canvas = props.canvas
  const clear = () => {
    canvas.width = 0
    canvas.height = 0
  }

  // Syncs the canvas bitmap with the page's scale and the display's pixel ratio.
  useKeyed(
    () => raster,
    (value) => {
      const controller = new AbortController()
      void props.paint(props.index, canvas, value.scale, controller.signal).catch(() => undefined)
      return () => controller.abort()
    },
    {
      otherwise: clear,
    },
  )

  // A page that leaves gives its bitmap back.
  useEffect(() => {
    return clear
  }, [])
  return (
    props.overlay &&
    props.overlay({
      index: props.index,
      scale: props.scale,
    })
  )
}
