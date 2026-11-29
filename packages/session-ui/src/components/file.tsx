/** @jsxImportSource react */
import { clsx } from "clsx"
import { sampledChecksum } from "@aicraft/util/encode"
import {
  areFilesEqual,
  areOptionsEqual,
  DEFAULT_VIRTUAL_FILE_METRICS,
  type DiffLineAnnotation,
  type FileContents,
  type FileDiffMetadata,
  File as PierreFile,
  type FileDiffOptions,
  FileDiff,
  type FileOptions,
  type LineAnnotation,
  type SelectedLineRange,
  type VirtualFileMetrics,
  VirtualizedFile,
  VirtualizedFileDiff,
  Virtualizer,
} from "@pierre/diffs"
import { type PreloadFileDiffResult, type PreloadMultiFileDiffResult } from "@pierre/diffs/ssr"
import { useEffect, useMemo, useRef, useState, type RefObject } from "react"
import { useMediaQuery } from "@aicraft/ui/react"
import { createDefaultOptions, styleVariables } from "../pierre"
import { markCommentedDiffLines, markCommentedFileLines } from "../pierre/commented-lines"
import { fixDiffSelection, findDiffSide, type DiffSelectionSide } from "../pierre/diff-selection"
import { useFileFind } from "../pierre/file-find"
import {
  applyViewerScheme,
  clearReadyWatcher,
  createReadyWatcher,
  getViewerHost,
  getViewerRoot,
  notifyShadowReady,
  observeViewerScheme,
  type ReadyWatcher,
} from "../pierre/file-runtime"
import {
  findCodeSelectionSide,
  findDiffLineNumber,
  findElement,
  findFileLineNumber,
  readShadowLineSelection,
} from "../pierre/file-selection"
import { createLineNumberSelectionBridge, restoreShadowTextSelection } from "../pierre/selection-bridge"
import { acquireVirtualizer, virtualizeLineThreshold, virtualMetrics } from "../pierre/virtualizer"
import { getWorkerPool } from "../pierre/worker"
import { FileMedia, type FileMediaOptions } from "./file-media"
import { FileSearchBar } from "./file-search"

const codeMetrics = {
  ...DEFAULT_VIRTUAL_FILE_METRICS,
  lineHeight: 24,
  spacing: 0,
} satisfies Partial<VirtualFileMetrics>

/** Stands in for an absent annotation list, so its identity does not change per render. */
const NO_ANNOTATIONS: never[] = []
const NO_RANGES: SelectedLineRange[] = []

type SharedProps<T> = {
  annotations?: LineAnnotation<T>[] | DiffLineAnnotation<T>[]
  selectedLines?: SelectedLineRange | null
  commentedLines?: SelectedLineRange[]
  onLineNumberSelectionEnd?: (selection: SelectedLineRange | null) => void
  onRendered?: () => void
  class?: string
  classList?: Record<string, boolean | undefined>
  media?: FileMediaOptions
  search?: FileSearchControl
}

export type FileSearchHandle = {
  focus: () => void
}

export type FileSearchControl = {
  register: (handle: FileSearchHandle | null) => void
}

export type TextFileProps<T = {}> = FileOptions<T, undefined> &
  SharedProps<T> & {
    mode: "text"
    file: FileContents
    annotations?: LineAnnotation<T>[]
    preloadedDiff?: PreloadMultiFileDiffResult<T, undefined>
  }

type DiffPreload<T> = PreloadMultiFileDiffResult<T, undefined> | PreloadFileDiffResult<T, undefined>

type DiffBaseProps<T> = FileDiffOptions<T, undefined> &
  SharedProps<T> & {
    mode: "diff"
    annotations?: DiffLineAnnotation<T>[]
    preloadedDiff?: DiffPreload<T>
    virtualize?: boolean
  }

type DiffPairProps<T> = DiffBaseProps<T> & {
  before: FileContents
  after: FileContents
  fileDiff?: undefined
}

type DiffPatchProps<T> = DiffBaseProps<T> & {
  fileDiff: FileDiffMetadata
  before?: undefined
  after?: undefined
}

export type DiffFileProps<T = {}> = DiffPairProps<T> | DiffPatchProps<T>
export type FileProps<T = {}> = TextFileProps<T> | DiffFileProps<T>

// ---------------------------------------------------------------------------
// Shared viewer hook
// ---------------------------------------------------------------------------

type MouseHit = {
  line: number | undefined
  numberColumn: boolean
  side?: DiffSelectionSide
}

type ViewerConfig = {
  enableLineSelection: boolean
  selectedLines: SelectedLineRange | null | undefined
  commentedLines: SelectedLineRange[]
  onLineSelectionEnd: (range: SelectedLineRange | null) => void

  // mode-specific callbacks
  lineFromMouseEvent: (event: MouseEvent) => MouseHit
  setSelectedLines: (
    range: SelectedLineRange | null,
    preserve?: {
      root: ShadowRoot
      text: Range
    },
  ) => void
  updateSelection: (preserveTextSelection: boolean) => void
  buildDragSelection: () => SelectedLineRange | undefined
  buildClickSelection: () => SelectedLineRange | undefined
  onDragStart: (hit: MouseHit) => void
  onDragMove: (hit: MouseHit) => void
  onDragReset: () => void
  markCommented: (root: ShadowRoot, ranges: SelectedLineRange[]) => void
}

type Viewer = {
  ready: ReadyWatcher
  wrapper: RefObject<HTMLDivElement | null>
  container: RefObject<HTMLDivElement | null>
  overlay: RefObject<HTMLDivElement | null>
  dragStart: () => number | undefined
  dragEnd: () => number | undefined
  lastSelection: () => SelectedLineRange | null
  setLastSelection: (range: SelectedLineRange | null) => void
  bridge: ReturnType<typeof createLineNumberSelectionBridge>
  getRoot: () => ShadowRoot | undefined
  getHost: () => HTMLElement | undefined
  find: ReturnType<typeof useFileFind>
  scheduleSelectionUpdate: () => void
  /** Re-applies the commented-line marks to the rows the viewer just drew. */
  remarkCommented: () => void
}

/**
 * The imperative half of a file viewer: the three elements Pierre draws into, the pointer state a drag builds, and the
 * find bar. Pierre owns the rows, so this holds refs rather than state; nothing here re-renders on its own.
 */
function useFileViewer(config: ViewerConfig) {
  const wrapper = useRef<HTMLDivElement | null>(null)
  const container = useRef<HTMLDivElement | null>(null)
  const overlay = useRef<HTMLDivElement | null>(null)
  const selectionFrame = useRef<number | undefined>(undefined)
  const dragFrame = useRef<number | undefined>(undefined)
  const dragStart = useRef<number | undefined>(undefined)
  const dragEnd = useRef<number | undefined>(undefined)
  const dragMoved = useRef(false)
  const lastSelection = useRef<SelectedLineRange | null>(null)
  const pendingSelectionEnd = useRef(false)
  const ready = useRef(createReadyWatcher())
  const bridge = useRef(createLineNumberSelectionBridge())
  const commentedCleanup = useRef<(() => void) | undefined>(undefined)

  // Listeners installed once read the current callbacks through this ref, so their identity never has to be a dep.
  const latest = useRef(config)
  latest.current = config

  const getRoot = () => getViewerRoot(container.current ?? undefined)
  const getHost = () => getViewerHost(container.current ?? undefined)
  const find = useFileFind({
    wrapper: () => wrapper.current ?? undefined,
    overlay: () => overlay.current ?? undefined,
    getRoot,
  })

  // -- selection scheduling --

  const scheduleSelectionUpdate = () => {
    if (selectionFrame.current !== undefined) return
    selectionFrame.current = requestAnimationFrame(() => {
      selectionFrame.current = undefined
      const finishing = pendingSelectionEnd.current
      latest.current.updateSelection(finishing)
      if (!pendingSelectionEnd.current) return
      pendingSelectionEnd.current = false
      latest.current.onLineSelectionEnd(lastSelection.current)
    })
  }
  const scheduleDragUpdate = () => {
    if (dragFrame.current !== undefined) return
    dragFrame.current = requestAnimationFrame(() => {
      dragFrame.current = undefined
      const selected = latest.current.buildDragSelection()
      if (selected) latest.current.setSelectedLines(selected)
    })
  }

  // -- commented line marks --

  const remarkCommented = () => {
    commentedCleanup.current?.()
    commentedCleanup.current = undefined
    const ranges = latest.current.commentedLines
    const root = getRoot()
    if (!root) return
    if (ranges.length === 0) {
      latest.current.markCommented(root, ranges)
      return
    }
    let frame: number | undefined
    const mark = () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = undefined
        latest.current.markCommented(root, ranges)
      })
    }
    const observer = new MutationObserver(mark)
    observer.observe(root, {
      childList: true,
      subtree: true,
    })
    mark()
    commentedCleanup.current = () => {
      observer.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }

  // -- effects --

  useEffect(() => observeViewerScheme(() => getViewerHost(container.current ?? undefined)), [])

  useEffect(() => {
    remarkCommented()
    return () => commentedCleanup.current?.()
  }, [config.commentedLines])

  // A selection the owner sets (restored from a cached view, revealed by a click elsewhere) is pushed into the viewer.
  useEffect(() => {
    latest.current.setSelectedLines(latest.current.selectedLines ?? null)
  }, [config.selectedLines])

  // The pointer handlers are installed once and read the drag state and callbacks through refs.
  useEffect(() => {
    const bridgeState = bridge
    const handleMouseDown = (event: MouseEvent) => {
      const current = latest.current
      if (!current.enableLineSelection) return
      if (event.button !== 0) return
      const hit = current.lineFromMouseEvent(event)
      if (hit.numberColumn) {
        bridge.current.begin(true, hit.line)
        return
      }
      if (hit.line === undefined) return
      bridge.current.begin(false, hit.line)
      dragStart.current = hit.line
      dragEnd.current = hit.line
      dragMoved.current = false
      current.onDragStart(hit)
    }
    const handleMouseMove = (event: MouseEvent) => {
      const current = latest.current
      if (!current.enableLineSelection) return
      const hit = current.lineFromMouseEvent(event)
      if (bridge.current.track(event.buttons, hit.line)) return
      if (dragStart.current === undefined) return
      if ((event.buttons & 1) === 0) {
        dragStart.current = undefined
        dragEnd.current = undefined
        dragMoved.current = false
        current.onDragReset()
        bridge.current.finish()
        return
      }
      if (hit.line === undefined) return
      dragEnd.current = hit.line
      dragMoved.current = true
      current.onDragMove(hit)
      scheduleDragUpdate()
    }
    const handleMouseUp = () => {
      const current = latest.current
      if (!current.enableLineSelection) return
      if (bridge.current.finish() === "numbers") return
      if (dragStart.current === undefined) return
      if (!dragMoved.current) {
        pendingSelectionEnd.current = false
        const selected = current.buildClickSelection()
        const next =
          selected &&
          lastSelection.current?.start === selected.start &&
          lastSelection.current.end === selected.end &&
          lastSelection.current.side === selected.side &&
          (lastSelection.current.endSide ?? lastSelection.current.side) === (selected.endSide ?? selected.side)
            ? null
            : selected
        if (next !== undefined) current.setSelectedLines(next)
        current.onLineSelectionEnd(next === undefined ? lastSelection.current : next)
        dragStart.current = undefined
        dragEnd.current = undefined
        dragMoved.current = false
        current.onDragReset()
        return
      }
      pendingSelectionEnd.current = true
      scheduleDragUpdate()
      scheduleSelectionUpdate()
      dragStart.current = undefined
      dragEnd.current = undefined
      dragMoved.current = false
      current.onDragReset()
    }
    const handleSelectionChange = () => {
      const current = latest.current
      if (!current.enableLineSelection) return
      if (dragStart.current === undefined) return
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed) return
      scheduleSelectionUpdate()
    }
    const target = container.current
    if (!target) return
    target.addEventListener("mousedown", handleMouseDown)
    target.addEventListener("mousemove", handleMouseMove)
    window.addEventListener("mouseup", handleMouseUp)
    document.addEventListener("selectionchange", handleSelectionChange)
    return () => {
      target.removeEventListener("mousedown", handleMouseDown)
      target.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handleMouseUp)
      document.removeEventListener("selectionchange", handleSelectionChange)
      bridgeState.current.reset()
    }
  }, [])

  useEffect(() => {
    const watcher = ready.current
    return () => {
      clearReadyWatcher(watcher)
      if (selectionFrame.current !== undefined) cancelAnimationFrame(selectionFrame.current)
      if (dragFrame.current !== undefined) cancelAnimationFrame(dragFrame.current)
      selectionFrame.current = undefined
      dragFrame.current = undefined
      dragStart.current = undefined
      dragEnd.current = undefined
      dragMoved.current = false
      bridge.current.reset()
      lastSelection.current = null
      pendingSelectionEnd.current = false
    }
  }, [])

  return {
    ready: ready.current,
    wrapper,
    container,
    overlay,
    dragStart: () => dragStart.current,
    dragEnd: () => dragEnd.current,
    lastSelection: () => lastSelection.current,
    setLastSelection: (range: SelectedLineRange | null) => {
      lastSelection.current = range
    },
    bridge: bridge.current,
    getRoot,
    getHost,
    find,
    scheduleSelectionUpdate,
    remarkCommented,
  } satisfies Viewer
}

type ModeAdapter = Omit<ViewerConfig, "enableLineSelection" | "selectedLines" | "commentedLines" | "onLineSelectionEnd">

type ModeConfig = {
  enableLineSelection: boolean
  selectedLines: SelectedLineRange | null | undefined
  commentedLines: SelectedLineRange[] | undefined
  onLineSelectionEnd: (range: SelectedLineRange | null) => void
}

type RenderTarget = {
  cleanUp: () => void
}

type AnnotationTarget<A> = {
  setLineAnnotations: (annotations: A[]) => void
  rerender: () => void
}

type VirtualStrategy = {
  get: () => Virtualizer | undefined
  cleanup: () => void
}

function useModeViewer(config: ModeConfig, adapter: ModeAdapter) {
  return useFileViewer({
    enableLineSelection: config.enableLineSelection,
    selectedLines: config.selectedLines,
    commentedLines: config.commentedLines ?? NO_RANGES,
    onLineSelectionEnd: config.onLineSelectionEnd,
    ...adapter,
  })
}

/** Registers the find bar's handle with the control the caller passed down. */
function useSearchHandle(opts: {
  search: FileSearchControl | undefined
  find: ReturnType<typeof useFileFind>
}) {
  const find = useRef(opts.find)
  find.current = opts.find
  const search = opts.search
  useEffect(() => {
    if (!search) return
    const handle = {
      focus: () => find.current.focus(),
    } satisfies FileSearchHandle
    search.register(handle)
    return () => search.register(null)
  }, [search])
}

function createLineCallbacks(opts: {
  viewer: Viewer
  normalize?: (range: SelectedLineRange | null) => SelectedLineRange | null | undefined
  onLineSelected?: (range: SelectedLineRange | null) => void
  onLineSelectionEnd?: (range: SelectedLineRange | null) => void
  onLineNumberSelectionEnd?: (selection: SelectedLineRange | null) => void
}) {
  const select = (range: SelectedLineRange | null) => {
    if (!opts.normalize) return range
    const next = opts.normalize(range)
    if (next !== undefined) return next
    return range
  }
  return {
    onLineSelected: (range: SelectedLineRange | null) => {
      const next = select(range)
      opts.viewer.setLastSelection(next)
      opts.onLineSelected?.(next)
    },
    onLineSelectionEnd: (range: SelectedLineRange | null) => {
      const next = select(range)
      opts.viewer.setLastSelection(next)
      opts.onLineSelectionEnd?.(next)
      if (!opts.viewer.bridge.consume(next)) return
      requestAnimationFrame(() => opts.onLineNumberSelectionEnd?.(next))
    },
  }
}

/**
 * Pushes the current annotations into the live viewer. `renderViewer` always draws with empty annotations, so this runs
 * after each draw and again whenever the list itself changes.
 */
function useAnnotationRerender<A>(opts: {
  viewer: Viewer
  current: () => AnnotationTarget<A> | undefined
  annotations: readonly A[]
}) {
  const applied = useRef(new WeakSet<AnnotationTarget<A>>())
  const find = useRef(opts.viewer.find)
  find.current = opts.viewer.find
  const apply = () => {
    const active = opts.current()
    if (!active) return
    const annotations = opts.annotations
    // renderViewer always draws with empty annotations, so skip the extra rerender when this instance has nothing
    // applied and nothing to apply.
    if (annotations.length === 0 && !applied.current.has(active)) return
    if (annotations.length === 0) applied.current.delete(active)
    else applied.current.add(active)
    active.setLineAnnotations([...annotations])
    active.rerender()
    requestAnimationFrame(() =>
      find.current.refresh({
        reset: true,
      }),
    )
  }
  useEffect(() => {
    apply()
  }, [opts.annotations])
  return apply
}

function notifyRendered(opts: {
  viewer: Viewer
  isReady: (root: ShadowRoot) => boolean
  settleFrames?: number
  onReady: () => void
}) {
  notifyShadowReady({
    state: opts.viewer.ready,
    container: opts.viewer.container.current!,
    getRoot: opts.viewer.getRoot,
    isReady: opts.isReady,
    settleFrames: opts.settleFrames,
    onReady: opts.onReady,
  })
}

function renderViewer<I extends RenderTarget>(opts: {
  viewer: Viewer
  current: I | undefined
  reset?: boolean
  create: () => I
  update?: (value: I) => void
  assign: (value: I) => void
  draw: (value: I) => void
  onReady: () => void
}) {
  clearReadyWatcher(opts.viewer.ready)
  const reset = opts.reset === true && opts.current !== undefined
  if (reset) opts.current?.cleanUp()
  const next = reset || !opts.current ? opts.create() : opts.current
  if (reset || !opts.current) {
    opts.viewer.container.current!.innerHTML = ""
    opts.assign(next)
  } else {
    opts.update?.(next)
  }
  opts.draw(next)
  applyViewerScheme(opts.viewer.getHost())
  opts.onReady()
}

function preserve(viewer: Viewer) {
  const wrapper = viewer.wrapper.current
  const container = viewer.container.current
  if (!wrapper || !container) return () => {}
  const root = scrollParent(wrapper)
  if (!root) return () => {}
  const high = container.getBoundingClientRect().height
  if (!high) return () => {}
  const top = wrapper.getBoundingClientRect().top - root.getBoundingClientRect().top
  const prev = container.style.minHeight
  container.style.minHeight = `${Math.ceil(high)}px`
  let done = false
  return () => {
    if (done) return
    done = true
    container.style.minHeight = prev
    const next = wrapper.getBoundingClientRect().top - root.getBoundingClientRect().top
    const delta = next - top
    if (delta) root.scrollTop += delta
  }
}

function scrollParent(el: HTMLElement): HTMLElement | undefined {
  let parent = el.parentElement
  while (parent) {
    const style = getComputedStyle(parent)
    if (style.overflowY === "auto" || style.overflowY === "scroll") return parent
    parent = parent.parentElement
  }
}

function createLocalVirtualStrategy(host: () => HTMLDivElement | undefined, enabled: () => boolean): VirtualStrategy {
  let virtualizer: Virtualizer | undefined
  let root: Document | HTMLElement | undefined
  const release = () => {
    virtualizer?.cleanUp()
    virtualizer = undefined
    root = undefined
  }
  return {
    get: () => {
      if (!enabled()) {
        release()
        return
      }
      if (typeof document === "undefined") return
      const wrapper = host()
      if (!wrapper) return
      const next = scrollParent(wrapper) ?? document
      if (virtualizer && root === next) return virtualizer
      release()
      virtualizer = new Virtualizer()
      root = next
      virtualizer.setup(next, next instanceof Document ? undefined : wrapper)
      return virtualizer
    },
    cleanup: release,
  }
}

function createSharedVirtualStrategy(host: () => HTMLDivElement | undefined, enabled: () => boolean): VirtualStrategy {
  let shared: NonNullable<ReturnType<typeof acquireVirtualizer>> | undefined
  const release = () => {
    shared?.release()
    shared = undefined
  }
  return {
    get: () => {
      if (!enabled()) {
        release()
        return
      }
      if (shared) return shared.virtualizer
      const container = host()
      if (!container) return
      const result = acquireVirtualizer(container)
      if (!result) return
      shared = result
      return result.virtualizer
    },
    cleanup: release,
  }
}

// Pierre draws nothing until its worker pool initializes, and a virtualizer that first sees an empty file at the top
// of its scroller anchors the file's bottom edge, then scrolls to the end once the rows arrive.
function usePoolReady() {
  const [settled, setSettled] = useState(false)
  const settledRef = useRef(settled)
  settledRef.current = settled
  return (pool: ReturnType<typeof getWorkerPool>) => {
    if (!pool || pool.isInitialized() || settledRef.current) return true
    void pool
      .initialize()
      .catch(() => undefined)
      .then(() => setSettled(true))
    return false
  }
}

function parseLine(node: HTMLElement) {
  if (!node.dataset.line) return
  const value = parseInt(node.dataset.line, 10)
  if (Number.isNaN(value)) return
  return value
}

function mouseHit(
  event: MouseEvent,
  line: (node: HTMLElement) => number | undefined,
  side?: (node: HTMLElement) => DiffSelectionSide | undefined,
): MouseHit {
  const path = event.composedPath()
  let numberColumn = false
  let value: number | undefined
  let branch: DiffSelectionSide | undefined
  for (const item of path) {
    if (!(item instanceof HTMLElement)) continue
    numberColumn = numberColumn || item.dataset.columnNumber != null
    if (value === undefined) value = line(item)
    if (branch === undefined && side) branch = side(item)
    if (numberColumn && value !== undefined && (side == null || branch !== undefined)) break
  }
  return {
    line: value,
    numberColumn,
    side: branch,
  }
}

function diffMouseSide(node: HTMLElement) {
  const type = node.dataset.lineType
  if (type === "change-deletion") return "deletions" satisfies DiffSelectionSide
  if (type === "change-addition" || type === "change-additions") return "additions" satisfies DiffSelectionSide
  if (node.dataset.code == null) return
  return node.hasAttribute("data-deletions") ? "deletions" : "additions"
}

function diffSelectionSide(node: Node | null) {
  const el = findElement(node)
  if (!el) return
  return findDiffSide(el)
}

// ---------------------------------------------------------------------------
// Shared JSX shell
// ---------------------------------------------------------------------------

function ViewerShell(props: {
  mode: "text" | "diff"
  viewer: Viewer
  class: string | undefined
  classList: Record<string, boolean | undefined> | undefined
}) {
  const find = props.viewer.find
  return (
    <div
      data-component="file"
      data-mode={props.mode}
      dir="ltr"
      style={styleVariables}
      className={clsx("relative select-text outline-none", props.classList, props.class)}
      ref={props.viewer.wrapper}
      tabIndex={0}
      onPointerDown={find.onPointerDown}
      onFocus={find.onFocus}
    >
      {find.open && (
        <FileSearchBar
          pos={find.pos}
          query={find.query}
          count={find.count}
          index={find.index}
          setInput={find.setInput}
          onInput={find.setQuery}
          onKeyDown={find.onInputKeyDown}
          onClose={find.close}
          onPrev={() => find.next(-1)}
          onNext={() => find.next(1)}
        />
      )}
      <div ref={props.viewer.container} />
      <div ref={props.viewer.overlay} className="pointer-events-none absolute inset-0 z-0" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// TextViewer
// ---------------------------------------------------------------------------

function TextViewer<T>(props: TextFileProps<T>) {
  const { file, annotations, selectedLines, commentedLines, search, onRendered, class: className, classList } = props
  // Every option Pierre takes is passed through untouched; the named props above are the ones this component reads.
  const { mode, media, onLineNumberSelectionEnd, onLineSelected, onLineSelectionEnd, preloadedDiff, ...others } = props
  const instance = useRef<PierreFile<T> | VirtualizedFile<T> | undefined>(undefined)
  const instanceVirtualizer = useRef<Virtualizer | undefined>(undefined)
  const lineCount = useMemo(() => {
    const value = file.contents
    const total = value.split("\n").length - (value.endsWith("\n") ? 1 : 0)
    return Math.max(1, total)
  }, [file.contents])
  const virtual = lineCount > virtualizeLineThreshold
  const virtualRef = useRef(virtual)
  virtualRef.current = virtual
  const host = useRef<HTMLDivElement | null>(null)

  // The strategies own a virtualizer across renders, so they are created once and read their inputs through refs.
  const virtuals = useRef<VirtualStrategy | undefined>(undefined)
  if (virtuals.current === undefined)
    virtuals.current = createLocalVirtualStrategy(() => host.current ?? undefined, () => virtualRef.current)
  const poolReady = usePoolReady()

  const lineFromMouseEvent = (event: MouseEvent): MouseHit => mouseHit(event, parseLine)
  const applySelection = (range: SelectedLineRange | null) => {
    const current = instance.current
    if (!current) return false
    if (virtual) {
      current.setSelectedLines(range)
      return true
    }
    const root = viewer.getRoot()
    if (!root) return false
    if (root.querySelectorAll("[data-line]").length < lineCount) return false
    if (!range) {
      current.setSelectedLines(null)
      return true
    }
    const start = Math.min(range.start, range.end)
    const end = Math.max(range.start, range.end)
    if (start < 1 || end > lineCount) {
      current.setSelectedLines(null)
      return true
    }
    if (!root.querySelector(`[data-line="${start}"]`) || !root.querySelector(`[data-line="${end}"]`)) {
      current.setSelectedLines(null)
      return true
    }
    const normalized = (() => {
      if (range.endSide != null)
        return {
          start: range.start,
          end: range.end,
        }
      if (range.side !== "deletions") return range
      if (root.querySelector("[data-deletions]") != null) return range
      return {
        start: range.start,
        end: range.end,
      }
    })()
    current.setSelectedLines(normalized)
    return true
  }
  const setSelectedLines = (range: SelectedLineRange | null) => {
    viewer.setLastSelection(range)
    applySelection(range)
  }
  const adapter: ModeAdapter = {
    lineFromMouseEvent,
    setSelectedLines,
    updateSelection: (preserveTextSelection) => {
      const root = viewer.getRoot()
      if (!root) return
      const selected = readShadowLineSelection({
        root,
        lineForNode: findFileLineNumber,
        sideForNode: findCodeSelectionSide,
        preserveTextSelection,
      })
      if (!selected) return
      setSelectedLines(selected.range)
      if (!preserveTextSelection || !selected.text) return
      restoreShadowTextSelection(root, selected.text)
    },
    buildDragSelection: () => {
      const start = viewer.dragStart()
      const end = viewer.dragEnd()
      if (start === undefined || end === undefined) return
      return {
        start: Math.min(start, end),
        end: Math.max(start, end),
      }
    },
    buildClickSelection: () => {
      const start = viewer.dragStart()
      if (start === undefined) return
      return {
        start,
        end: start,
      }
    },
    onDragStart: () => {},
    onDragMove: () => {},
    onDragReset: () => {},
    markCommented: markCommentedFileLines,
  }
  const viewer = useModeViewer(
    {
      enableLineSelection: props.enableLineSelection === true,
      selectedLines,
      commentedLines,
      onLineSelectionEnd: (range) => onLineSelectionEnd?.(range),
    },
    adapter,
  )
  host.current = viewer.wrapper.current

  const lineCallbacks = createLineCallbacks({
    viewer,
    onLineSelected: (range) => onLineSelected?.(range),
    onLineSelectionEnd: (range) => onLineSelectionEnd?.(range),
    onLineNumberSelectionEnd: (range) => onLineNumberSelectionEnd?.(range),
  })
  const options = {
    ...createDefaultOptions<T>("unified"),
    ...others,
    ...lineCallbacks,
  }
  const notify = () => {
    notifyRendered({
      viewer,
      isReady: (root) => {
        if (virtual) return root.querySelector("[data-line]") != null
        return root.querySelectorAll("[data-line]").length >= lineCount
      },
      onReady: () => {
        applySelection(viewer.lastSelection())
        viewer.remarkCommented()
        viewer.find.refresh({
          reset: true,
        })
        onRendered?.()
      },
    })
  }
  useSearchHandle({
    search,
    find: viewer.find,
  })
  const applyAnnotations = useAnnotationRerender<LineAnnotation<T>>({
    viewer,
    current: () => instance.current,
    annotations: annotations ?? NO_ANNOTATIONS,
  })

  // Pierre is imperative: this syncs the instance with the current props after every render. When the options and
  // contents are unchanged it only re-draws from cache, and it writes no state of its own, so it cannot loop.
  useEffect(() => {
    const workerPool = getWorkerPool()
    const strategy = virtuals.current!
    const virtualizer = strategy.get()
    if (virtualizer && !poolReady(workerPool)) return
    // An instance keeps the virtualizer it was built with; options and contents update in place.
    const reset = instance.current !== undefined && instanceVirtualizer.current !== virtualizer
    const forceRender =
      !reset && instance.current !== undefined && !areOptionsEqual(instance.current.options, options)
    renderViewer({
      viewer,
      current: instance.current,
      reset,
      create: () =>
        virtualizer
          ? new VirtualizedFile<T>(options, virtualizer, codeMetrics, workerPool)
          : new PierreFile<T>(options, workerPool),
      update: (value) => value.setOptions(options),
      assign: (value) => {
        instance.current = value
        instanceVirtualizer.current = virtualizer
      },
      draw: (value) => {
        value.render({
          file,
          forceRender,
          lineAnnotations: [],
          containerWrapper: viewer.container.current!,
        })
      },
      onReady: () => {
        notify()
        applyAnnotations()
      },
    })
  })

  // -- cleanup --

  useEffect(() => {
    const strategy = virtuals.current!
    return () => {
      instance.current?.cleanUp()
      instance.current = undefined
      instanceVirtualizer.current = undefined
      strategy.cleanup()
    }
  }, [])
  return <ViewerShell mode="text" viewer={viewer} class={className} classList={classList} />
}

// ---------------------------------------------------------------------------
// DiffViewer
// ---------------------------------------------------------------------------

function DiffViewer<T>(props: DiffFileProps<T>) {
  const {
    fileDiff,
    before,
    after,
    virtualize,
    annotations,
    selectedLines,
    commentedLines,
    search,
    onRendered,
    class: className,
    classList,
  } = props
  const { mode, media, onLineNumberSelectionEnd, onLineSelected, onLineSelectionEnd, preloadedDiff, ...others } = props
  const instance = useRef<FileDiff<T> | undefined>(undefined)
  const instanceVirtualizer = useRef<Virtualizer | undefined>(undefined)
  const instanceWorkerPool = useRef<ReturnType<typeof getWorkerPool> | undefined>(undefined)
  const instanceVirtualHunkSeparators = useRef<FileDiffOptions<T, undefined>["hunkSeparators"] | undefined>(undefined)
  const instanceFileDiff = useRef<FileDiffMetadata | undefined>(undefined)
  const instanceBefore = useRef<FileContents | undefined>(undefined)
  const instanceAfter = useRef<FileContents | undefined>(undefined)
  const dragSide = useRef<DiffSelectionSide | undefined>(undefined)
  const dragEndSide = useRef<DiffSelectionSide | undefined>(undefined)
  const pendingReveal = useRef<SelectedLineRange | undefined>(undefined)

  const mobile = useMediaQuery("(max-width: 640px)")
  const lineFromMouseEvent = (event: MouseEvent): MouseHit => mouseHit(event, findDiffLineNumber, diffMouseSide)

  // Rows outside a virtualized window are not in the DOM yet; keep the range so Pierre applies it when they render.
  const fixSelection = (range: SelectedLineRange | null) => {
    const fixed = fixDiffSelection(viewer.getRoot(), range)
    return fixed === null && instance.current instanceof VirtualizedFileDiff ? range : fixed
  }
  const setSelectedLines = (
    range: SelectedLineRange | null,
    preserveText?: {
      root: ShadowRoot
      text: Range
    },
  ) => {
    const active = instance.current
    if (!active) return
    const fixed = fixSelection(range)
    if (fixed === undefined) {
      viewer.setLastSelection(range)
      return
    }
    viewer.setLastSelection(fixed)
    active.setSelectedLines(fixed)
    restoreShadowTextSelection(preserveText?.root, preserveText?.text)
  }
  const adapter: ModeAdapter = {
    lineFromMouseEvent,
    setSelectedLines,
    updateSelection: (preserveTextSelection) => {
      const root = viewer.getRoot()
      if (!root) return
      const selected = readShadowLineSelection({
        root,
        lineForNode: findDiffLineNumber,
        sideForNode: diffSelectionSide,
        preserveTextSelection,
      })
      if (!selected) return
      if (selected.text) {
        setSelectedLines(selected.range, {
          root,
          text: selected.text,
        })
        return
      }
      setSelectedLines(selected.range)
    },
    buildDragSelection: () => {
      const start = viewer.dragStart()
      const end = viewer.dragEnd()
      if (start === undefined || end === undefined) return
      const selected: SelectedLineRange = {
        start,
        end,
      }
      if (dragSide.current) selected.side = dragSide.current
      if (dragEndSide.current && dragSide.current && dragEndSide.current !== dragSide.current)
        selected.endSide = dragEndSide.current
      return selected
    },
    buildClickSelection: () => {
      const start = viewer.dragStart()
      if (start === undefined) return
      const selected: SelectedLineRange = {
        start,
        end: start,
      }
      if (dragSide.current) selected.side = dragSide.current
      return selected
    },
    onDragStart: (hit) => {
      dragSide.current = hit.side
      dragEndSide.current = hit.side
    },
    onDragMove: (hit) => {
      dragEndSide.current = hit.side
    },
    onDragReset: () => {
      dragSide.current = undefined
      dragEndSide.current = undefined
    },
    markCommented: markCommentedDiffLines,
  }
  const viewer = useModeViewer(
    {
      enableLineSelection: props.enableLineSelection === true,
      selectedLines,
      commentedLines,
      onLineSelectionEnd: (range) => onLineSelectionEnd?.(range),
    },
    adapter,
  )
  const virtualEnabled = useRef(virtualize !== false)
  virtualEnabled.current = virtualize !== false
  const virtuals = useRef<VirtualStrategy | undefined>(undefined)
  if (virtuals.current === undefined)
    virtuals.current = createSharedVirtualStrategy(() => viewer.container.current ?? undefined, () => virtualEnabled.current)
  const poolReady = usePoolReady()
  const large = useMemo(() => {
    if (fileDiff) {
      const removed = fileDiff.deletionLines.join("")
      const added = fileDiff.additionLines.join("")
      return Math.max(removed.length, added.length) > 500_000
    }
    const removed = before?.contents ?? ""
    const added = after?.contents ?? ""
    return Math.max(removed.length, added.length) > 500_000
  }, [fileDiff, before, after])
  const largeOptions = {
    lineDiffType: "none",
    maxLineDiffLength: 0,
    tokenizeMaxLineLength: 1,
  } satisfies Pick<FileDiffOptions<T, undefined>, "lineDiffType" | "maxLineDiffLength" | "tokenizeMaxLineLength">
  const lineCallbacks = createLineCallbacks({
    viewer,
    normalize: fixSelection,
    onLineSelected: (range) => onLineSelected?.(range),
    onLineSelectionEnd: (range) => onLineSelectionEnd?.(range),
    onLineNumberSelectionEnd: (range) => onLineNumberSelectionEnd?.(range),
  })

  // A virtualized diff only renders rows near the viewport, so jumping to a selection must scroll it into range first.
  const revealSelection = () => {
    const active = instance.current
    const range = pendingReveal.current
    if (!active || !range) return
    const virtualizer = instanceVirtualizer.current
    if (!(active instanceof VirtualizedFileDiff) || !virtualizer) {
      pendingReveal.current = undefined
      return
    }
    const position = active.getLinePosition(Math.min(range.start, range.end), range.side)
    const root = virtualizer.getRoot()
    // Keep the request until the diff has a layout to measure; the next render retries it.
    if (!position || !root) return
    pendingReveal.current = undefined
    const container = viewer.container.current
    if (!container) return
    const top = virtualizer.getOffsetInScrollContainer(container) + position.top
    const scrollTop = virtualizer.getScrollTop()
    const height = root instanceof Document ? window.innerHeight : root.clientHeight
    if (top >= scrollTop && top + position.height <= scrollTop + height) return
    virtualizer.scrollTo({
      top: top - height / 2,
    })
  }

  const notify = (done?: VoidFunction) => {
    notifyRendered({
      viewer,
      isReady: (root) => root.querySelector("[data-line]") != null,
      settleFrames: 1,
      onReady: () => {
        done?.()
        setSelectedLines(viewer.lastSelection())
        viewer.remarkCommented()
        revealSelection()
        viewer.find.refresh({
          reset: true,
        })
        onRendered?.()
      },
    })
  }
  useSearchHandle({
    search,
    find: viewer.find,
  })
  const applyAnnotations = useAnnotationRerender<DiffLineAnnotation<T>>({
    viewer,
    current: () => instance.current,
    annotations: annotations ?? NO_ANNOTATIONS,
  })
  const options = {
    ...createDefaultOptions<T>(props.diffStyle),
    ...others,
    ...lineCallbacks,
    ...(large ? largeOptions : {}),
    ...(mobile ? { disableLineNumbers: props.disableLineNumbers ?? true } : {}),
  }

  // A new selection from the owner opens where it points, even though the virtualizer only holds the rows near the
  // viewport; `revealSelection` scrolls the target into range before Pierre applies the range.
  useEffect(() => {
    pendingReveal.current = selectedLines ?? undefined
    revealSelection()
  }, [selectedLines])

  // Pierre is imperative: this syncs the instance with the current props after every render. When the options and
  // contents are unchanged it only re-draws from cache, and it writes no state of its own, so it cannot loop.
  useEffect(() => {
    // Worker render options override per-viewer options, including the large-file fallback.
    const workerPool = getWorkerPool(large ? "none" : "word-line")
    const strategy = virtuals.current!
    const virtualizer = strategy.get()
    if (virtualizer && !poolReady(workerPool)) return
    const beforeContents = before?.contents ?? ""
    const afterContents = after?.contents ?? ""
    const done = preserve(viewer)
    const cacheKey = (contents: string) => {
      if (!large) return sampledChecksum(contents, contents.length)
      return sampledChecksum(contents)
    }
    const nextBefore = before
      ? {
          ...before,
          contents: beforeContents,
          cacheKey: cacheKey(beforeContents),
        }
      : undefined
    const nextAfter = after
      ? {
          ...after,
          contents: afterContents,
          cacheKey: cacheKey(afterContents),
        }
      : undefined
    const targetChanged =
      fileDiff !== undefined
        ? instanceFileDiff.current !== fileDiff
        : instanceFileDiff.current !== undefined ||
          nextBefore === undefined ||
          nextAfter === undefined ||
          instanceBefore.current === undefined ||
          instanceAfter.current === undefined ||
          !areFilesEqual(instanceBefore.current, nextBefore) ||
          !areFilesEqual(instanceAfter.current, nextAfter)
    // Pierre beta virtualized instances retain their first diff target and resolve separator metrics at construction.
    // Plain timeline diffs can retain the instance as content streams; virtualized viewers reset only when that is unsafe.
    const reset =
      instance.current !== undefined &&
      (instanceVirtualizer.current !== virtualizer ||
        instanceWorkerPool.current !== workerPool ||
        (virtualizer !== undefined &&
          (instanceVirtualHunkSeparators.current !== options.hunkSeparators || targetChanged)))
    const forceRender =
      !reset && instance.current !== undefined && !areOptionsEqual(instance.current.options, options)
    renderViewer({
      viewer,
      current: instance.current,
      reset,
      create: () =>
        virtualizer
          ? new VirtualizedFileDiff<T>(options, virtualizer, virtualMetrics, workerPool)
          : new FileDiff<T>(options, workerPool),
      update: (value) => value.setOptions(options),
      assign: (value) => {
        instance.current = value
        instanceVirtualizer.current = virtualizer
        instanceWorkerPool.current = workerPool
        instanceVirtualHunkSeparators.current = virtualizer ? options.hunkSeparators : undefined
        instanceFileDiff.current = fileDiff
        instanceBefore.current = nextBefore
        instanceAfter.current = nextAfter
      },
      draw: (value) => {
        const container = viewer.container.current
        if (!container) return
        if (fileDiff) {
          value.render({
            fileDiff,
            forceRender,
            lineAnnotations: [],
            containerWrapper: container,
          })
          return
        }
        if (!nextBefore || !nextAfter) return
        value.render({
          oldFile: nextBefore,
          newFile: nextAfter,
          forceRender,
          lineAnnotations: [],
          containerWrapper: container,
        })
      },
      onReady: () => {
        notify(done)
        applyAnnotations()
      },
    })
    return done
  })

  // -- cleanup --

  useEffect(() => {
    const strategy = virtuals.current!
    return () => {
      instance.current?.cleanUp()
      instance.current = undefined
      instanceVirtualizer.current = undefined
      instanceWorkerPool.current = undefined
      instanceVirtualHunkSeparators.current = undefined
      instanceFileDiff.current = undefined
      instanceBefore.current = undefined
      instanceAfter.current = undefined
      strategy.cleanup()
      dragSide.current = undefined
      dragEndSide.current = undefined
    }
  }, [])
  return <ViewerShell mode="diff" viewer={viewer} class={className} classList={classList} />
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function File<T>(props: FileProps<T>) {
  const fallback = () => (props.mode === "text" ? <TextViewer {...props} /> : <DiffViewer {...props} />)
  return <FileMedia media={props.media} fallback={fallback} />
}
