import { clsx } from "clsx"
import { JSX, PointerEvent, useMemo, createElement, useEffect, useState } from "react"
import { produce } from "immer"
import { ErrorBoundary, useResizeObserver } from "@aicraft/ui/react"
import { PreviewControls } from "@aicraft/ui/preview-controls"
import { useDialog } from "@aicraft/ui/context/dialog"
import { FileIcon } from "@aicraft/ui/file-icon"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { ImagePreview } from "@aicraft/ui/image-preview"
import { Loader } from "@aicraft/ui/loader"
import { showToast } from "@aicraft/ui/toast"
import { Markdown } from "@aicraft/session-ui/markdown"
import { MarkdownProvider, useMarkdown } from "@aicraft/session-ui/context/markdown"
import { artifactKind, type ArtifactKind } from "@aicraft/util/artifact"
import { getDirectory, getFilename } from "@aicraft/util/path"
import { useKeyed, usePlugin, type FileContent, type MountedSession, type SessionScreen } from "@aicraft/aix/gui"
import {
  blobUrlFromContent,
  bytesFromContent,
  contentBytes,
  parseDelimited,
  resolveArtifactPath,
  splitFrontmatter,
  type FrontmatterProperty,
} from "./artifact"
import { FileViewer } from "@aicraft/aix/gui/file"
import { ArtifactToolbar } from "./artifact-toolbar"
/** @jsxImportSource react */
type ArtifactMode = "preview" | "source"

/** Facts a viewer learns from the decoded media, shown in the toolbar. */
type ArtifactInfo = {
  width?: number
  height?: number
  duration?: number
  rows?: number
  columns?: number
  /** Facts a plugin's viewer reports, already localized. */
  details?: readonly string[]
}
type ViewerState = {
  readonly mode: ArtifactMode
  readonly info: ArtifactInfo
  readonly undecodable: boolean
  /** Why the file shows as binary, when a viewer said. */
  readonly reason?: string
}
type MediaProps = {
  path: string
  content: FileContent
  onInfo: (info: ArtifactInfo) => void
  /** The browser could not decode the bytes; the host falls back to the binary placeholder. */
  onError: () => void
}

/** Kinds that render a preview from their text and can toggle back to highlighted source. */
const previewableKinds: readonly ArtifactKind[] = ["svg", "html", "markdown", "mermaid", "table"]

/**
 * Renders a loaded non-text file: media, documents, and data get a dedicated viewer with a toolbar;
 * previewable text kinds can switch to `source`, which the host supplies (its code view).
 */
export default function ArtifactView(props: {
  session: MountedSession
  screen: SessionScreen
  path: string
  content: FileContent
  cacheKey?: string
  source: JSX.Element
}) {
  const ctx = usePlugin()
  const locale = ctx.locale
  // Media the browser could not decode falls back to the binary placeholder.
  const initial: ViewerState = {
    mode: "preview",
    info: {},
    undecodable: false,
  }
  // The viewer state belongs to one loaded content: a reloaded file starts from the preview again.
  const [saved, setSaved] = useState({
    ...initial,
    content: props.content,
  })
  const state = () => {
    const value = saved
    return value.content === props.content ? value : initial
  }
  const change = (next: Partial<ViewerState>) =>
    setSaved({
      ...state(),
      ...next,
      content: props.content,
    })
  // 同一个查看器会换成另一份内容或另一个文件；kind 冻结在首渲染会让换文件后仍按旧类型渲染。
  const kind = (() => {
    if (props.content.type === "binary" && !props.content.mimeType) return "binary"
    if (state().undecodable) return "binary"
    return artifactKind(props.path)
  })()
  const previewable = useMemo(() => {
    const value = kind
    return value !== "binary" && previewableKinds.includes(value)
  }, [kind])
  const table = useMemo(
    () =>
      kind === "table"
        ? parseDelimited(props.content.content, props.path.toLowerCase().endsWith(".tsv") ? "\t" : ",")
        : undefined,
    [kind, props.content, props.path],
  )
  const meta = useMemo(() => {
    const parsed = table
    const info: ArtifactInfo = parsed
      ? {
          rows: parsed.total,
          columns: parsed.columns,
        }
      : state().info
    return [
      info.duration ? formatDuration(info.duration) : undefined,
      info.width && info.height ? `${info.width} × ${info.height}` : undefined,
      info.columns !== undefined ? ctx.plural("view.table.columns", info.columns) : undefined,
      info.rows !== undefined ? ctx.plural("view.table.rows", Math.max(0, info.rows - 1)) : undefined,
      ...(info.details ?? []),
      formatBytes(locale.locale(), contentBytes(props.content)),
    ].filter((item): item is string => !!item)
  }, [table, saved, props.content, locale.locale()])

  // A file that fails also drops the facts its viewer reported, such as a page count.
  const fail = (reason?: string) =>
    change({
      undecodable: true,
      info: {},
      reason,
    })
  const media = {
    onInfo: (info: ArtifactInfo) =>
      change({
        info,
      }),
    onError: () => fail(ctx.t("view.loadFailed")),
  }
  const size = () => formatBytes(locale.locale(), contentBytes(props.content))

  // A kind the file view does not render itself goes to the first plugin viewer that lists it.
  // 注册表在插件加载后才填满，读的是当前列表而不是首渲染的快照。
  const viewer = kind === "binary" ? undefined : ctx.list(FileViewer).find((item) => item.kinds.includes(kind))
  const rendered = () =>
    kind === "markdown" ? (
      <div
        data-slot="artifact-document-stage"
        data-kind="markdown"
        data-document-surface-inset
        data-document-surface-scrollport
        data-document-surface-column
        className="min-h-0 flex-1 overflow-auto"
        data-scrollable
      >
        <ArtifactMarkdown
          session={props.session}
          path={props.path}
          text={props.content.content}
          cacheKey={props.cacheKey}
        />
      </div>
    ) : (
      <ArtifactMermaid text={props.content.content} cacheKey={props.cacheKey} />
    )
  return (
    <div data-slot="artifact-view" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <ArtifactToolbar
        session={props.session}
        screen={props.screen}
        path={props.path}
        text={
          props.content.type !== "binary" && previewableKinds.includes(artifactKind(props.path))
            ? props.content.content
            : undefined
        }
        mode={state().mode}
        onModeChange={
          previewable
            ? (mode) =>
                change({
                  mode,
                })
            : undefined
        }
        meta={meta}
        html={kind === "html"}
      />
      {!previewable || state().mode === "preview" ? (
        kind === "image" || kind === "svg" ? (
          <ArtifactImage path={props.path} content={props.content} {...media} />
        ) : kind === "video" ? (
          <ArtifactVideo path={props.path} content={props.content} {...media} />
        ) : kind === "audio" ? (
          <ArtifactAudio path={props.path} content={props.content} {...media} />
        ) : kind === "pdf" || kind === "html" ? (
          <ArtifactFrame path={props.path} content={props.content} kind={kind === "pdf" ? "pdf" : "html"} />
        ) : kind === "font" ? (
          <ArtifactFont path={props.path} content={props.content} />
        ) : table ? (
          <ArtifactTable parsed={table} />
        ) : kind === "markdown" || kind === "mermaid" ? (
          rendered()
        ) : viewer ? (
          // Keyed, so another viewer for the file mounts with bytes of its own.
          <ArtifactViewer
            viewer={viewer}
            path={props.path}
            size={size()}
            content={props.content}
            onDetails={(details) =>
              change({
                info: {
                  details,
                },
              })
            }
            onError={fail}
          />
        ) : (
          <ArtifactBinary path={props.path} size={size()} reason={state().reason} />
        )
      ) : (
        props.source
      )}
    </div>
  )
}
function formatBytes(locale: string, bytes: number) {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const
  const index = Math.min(units.length - 1, bytes > 0 ? Math.floor(Math.log10(bytes) / 3) : 0)
  const value = bytes / 1000 ** index
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: units[index],
    // "short" bytes render as the singular "byte"; the long form pluralizes correctly.
    unitDisplay: index === 0 ? "long" : "short",
    maximumFractionDigits: value >= 100 || index === 0 ? 0 : 1,
  }).format(value)
}
function formatDuration(seconds: number) {
  const total = Math.round(seconds)
  const minutes = Math.floor(total / 60)
  return `${minutes}:${String(total % 60).padStart(2, "0")}`
}
function createMediaUrl(content: () => FileContent) {
  const current = content()
  // A streamed file carries its own URL; a buffered one is a blob this component owns and revokes.
  const blob = useMemo(() => (current.url ? undefined : blobUrlFromContent(current)), [current])
  useEffect(() => {
    if (!blob) return
    return () => URL.revokeObjectURL(blob)
  }, [blob])
  return current.url ?? blob
}

/** Holds the pane until the media's first frame, so a file still streaming never shows as blank. */
function MediaLoading() {
  const ctx = usePlugin()
  return (
    <div
      role="status"
      aria-label={ctx.t("common.loading")}
      className="pointer-events-none absolute inset-0 flex items-center justify-center text-text-weak"
    >
      <Loader className="size-4" />
    </div>
  )
}

/** Images and SVG previews: each decoded image owns its viewport. */
function ArtifactImage(props: MediaProps) {
  const url = createMediaUrl(() => props.content)
  return url && <ImageStage {...props} src={url} />
}
function ImageStage(
  props: MediaProps & {
    src: string
  },
) {
  const [view, setView] = useState(() => ({
    width: 0,
    height: 0,
    imageWidth: 0,
    imageHeight: 0,
    zoom: 1,
    x: 0,
    y: 0,
    dragging: false,
  }))
  const fit = () =>
    Math.min(
      artifactKind(props.path) === "svg" ? Infinity : 1,
      Math.max(1, view.width - 48) / (view.imageWidth || 1),
      Math.max(1, view.height - 48) / (view.imageHeight || 1),
    )
  const minZoom = () => Math.min(0.25, 1 / fit())
  const maxZoom = () => Math.max(8, 1 / fit())
  const bound = (offset: number, image: number, zoom: number) => {
    // Keep the fitted footprint covered, including its letterboxing. Clamping to
    // the stage edges instead would move the anchor during small pinch increments.
    const limit = Math.max(0, (image * fit() * (zoom - 1)) / 2)
    return Math.max(-limit, Math.min(limit, offset))
  }
  const x = () => bound(view.x, view.imageWidth, view.zoom)
  const y = () => bound(view.y, view.imageHeight, view.zoom)
  const reset = () =>
    setView((previous) => ({
      ...previous,
      zoom: 1,
      x: 0,
      y: 0,
    }))
  const pan = (left: number, top: number) =>
    setView((previous) => ({
      ...previous,
      x: bound(left, view.imageWidth, view.zoom),
      y: bound(top, view.imageHeight, view.zoom),
    }))
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  let drag:
    | {
        id: number
        clientX: number
        clientY: number
        x: number
        y: number
      }
    | undefined
  let dragged = false
  const cursor = () => {
    if (view.zoom <= 1) return undefined
    return view.dragging ? "grabbing" : "grab"
  }
  const endDrag = (event: PointerEvent) => {
    if (event.pointerId !== drag?.id) return
    drag = undefined
    setView((view) =>
      produce(view, (draft) => {
        draft.dragging = false
      }),
    )
  }
  const zoomAt = (zoom: number, clientX: number, clientY: number) => {
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    const next = Math.max(minZoom(), Math.min(maxZoom(), zoom))
    const ratio = next / view.zoom
    const anchor = {
      x: clientX - rect.left - rect.width / 2,
      y: clientY - rect.top - rect.height / 2,
    }
    setView((previous) => ({
      ...previous,
      zoom: next,
      x: bound(anchor.x - (anchor.x - x()) * ratio, view.imageWidth, next),
      y: bound(anchor.y - (anchor.y - y()) * ratio, view.imageHeight, next),
    }))
  }
  const zoomBy = (factor: number) => {
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    zoomAt(view.zoom * factor, rect.left + rect.width / 2, rect.top + rect.height / 2)
  }
  useResizeObserver(
    () => [stage],
    () => {
      if (!stage) return
      setView((previous) => ({
        ...previous,
        width: stage.clientWidth,
        height: stage.clientHeight,
        x: x(),
        y: y(),
      }))
    },
  )
  return (
    <div
      ref={setStage}
      data-slot="artifact-stage"
      data-zoom={view.zoom === 1 ? "fit" : "actual"}
      data-overflow={fit() < 1 || undefined}
      className="relative min-h-0 flex-1 overflow-hidden"
      onWheel={(event) => {
        if (!view.imageWidth || (!event.ctrlKey && view.zoom <= 1)) return

        // Chromium delivers trackpad pinch as Ctrl-wheel. Consume it here before
        // Desktop's window-level zoom handler; ordinary fitted scrolling stays native.
        event.preventDefault()
        event.stopPropagation()
        const unit = [1, 16, view.height][event.deltaMode] ?? 1
        if (event.ctrlKey) {
          zoomAt(view.zoom * Math.exp((-event.deltaY * unit) / 100), event.clientX, event.clientY)
          return
        }

        // Use the OS's trackpad momentum directly, with no second animation loop.
        pan(x() - event.deltaX * unit, y() - event.deltaY * unit)
      }}
    >
      <img
        data-slot="artifact-media"
        src={props.src}
        alt={getFilename(props.path)}
        draggable={false}
        className="absolute left-1/2 top-1/2 select-none"
        style={{
          width: view.imageWidth ? `${view.imageWidth * fit()}px` : undefined,
          height: view.imageHeight ? `${view.imageHeight * fit()}px` : undefined,
          maxWidth: "none",
          maxHeight: "none",
          transform: `translate(-50%, -50%) translate(${x()}px, ${y()}px) scale(${view.zoom})`,
          touchAction: view.zoom > 1 ? "none" : "auto",
          cursor: cursor(),
        }}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return
          dragged = false
          if (view.zoom <= 1) return
          drag = {
            id: event.pointerId,
            clientX: event.clientX,
            clientY: event.clientY,
            x: x(),
            y: y(),
          }
          event.currentTarget.setPointerCapture(event.pointerId)
          setView((view) =>
            produce(view, (draft) => {
              draft.dragging = true
            }),
          )
        }}
        onPointerMove={(event) => {
          if (!drag || drag.id !== event.pointerId) return
          const dx = event.clientX - drag.clientX
          const dy = event.clientY - drag.clientY
          if (!dragged && Math.hypot(dx, dy) < 3) return
          dragged = true
          pan(drag.x + dx, drag.y + dy)
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onError={() => props.onError()}
        onLoad={(event) => {
          const image = event.currentTarget
          const width = image.naturalWidth || image.width || image.clientWidth || 300
          const height = image.naturalHeight || image.height || image.clientHeight || 150
          setView((previous) => ({
            ...previous,
            imageWidth: width,
            imageHeight: height,
            width: stage?.clientWidth ?? 0,
            height: stage?.clientHeight ?? 0,
          }))
          props.onInfo({
            width,
            height,
          })
        }}
        onClick={(event) => {
          if (dragged) {
            dragged = false
            return
          }
          if (view.zoom !== 1) return reset()
          zoomAt(1 / fit(), event.clientX, event.clientY)
        }}
      />
      {!view.imageWidth && <MediaLoading />}
      <PreviewControls
        disabled={!view.imageWidth}
        zoomInDisabled={view.zoom >= maxZoom()}
        zoomOutDisabled={view.zoom <= minZoom()}
        onZoomIn={() => zoomBy(1.25)}
        onZoomOut={() => zoomBy(1 / 1.25)}
        onFit={reset}
      />
    </div>
  )
}
function ArtifactVideo(props: MediaProps) {
  const ctx = usePlugin()
  const dialog = useDialog()
  const url = createMediaUrl(() => props.content)
  const [loadedUrl, setLoadedUrl] = useState<string>()
  const [paused, setPaused] = useState(true)
  const [active, setActive] = useState(false)
  const [open, setOpen] = useState(false)
  const [box, setBox] = useState(() => ({
    left: 0,
    top: 0,
    ready: false,
  }))
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  const clearIdle = () => {
    if (idleTimer !== undefined) clearTimeout(idleTimer)
    idleTimer = undefined
  }
  const wake = () => {
    setActive(true)
    clearIdle()
    idleTimer = setTimeout(() => setActive(false), 2500)
  }
  useEffect(() => {
    return clearIdle
  }, [])

  // The preview fills the window and borrows this <video> element, so playback carries on as it flies out and back.
  const expand = () => {
    const el = video
    if (!el?.videoWidth || open || !stage?.contains(el)) return
    setOpen(true)
    dialog.show(
      () => <ImagePreview src={el.currentSrc} alt={getFilename(props.path)} video={el} />,
      () => setOpen(false),
    )
  }
  const measure = () => {
    if (!video || video.offsetWidth === 0 || video.offsetHeight === 0) return

    // Chromium's media controls place the 48x48 fullscreen slot 48px from the right edge (beside the
    // 48px overflow button) and 24px above the bottom edge (above the 24px timeline scrubber).
    setBox({
      left: video.offsetLeft + video.offsetWidth - 96,
      top: video.offsetTop + video.offsetHeight - 72,
      ready: true,
    })
  }
  useResizeObserver(
    () => [stage, video],
    () => measure(),
  )
  const controlsVisible = () => !open && (paused || active)
  return (
    <div
      ref={setStage}
      data-slot="artifact-stage"
      data-zoom="fit"
      className="relative min-h-0 flex-1 overflow-hidden"
      onPointerMove={wake}
      onPointerLeave={() => {
        clearIdle()
        setActive(false)
      }}
    >
      <div className="absolute inset-0 flex items-center justify-center p-6">
        <video
          ref={setVideo}
          data-slot="artifact-media"
          className="w-full bg-black"
          controls
          preload="metadata"
          playsInline
          onError={() => props.onError()}
          src={url}
          onClick={(event) => {
            // Chromium's controls answer the second click of a double click with a native fullscreen request, which
            // covers the preview the double click opens. Opting out with controlslist="nofullscreen" would also end
            // their click-to-play. The fullscreen element ready check refuses an open popover, so the video is one
            // while its controls handle this click, and is released before the next frame renders.
            const el = event.currentTarget

            // In native fullscreen, the controls' own exit must run; showPopover would throw there.
            if (event.detail < 2 || document.fullscreenElement === el) return
            el.setAttribute("popover", "manual")
            el.showPopover?.()
            requestAnimationFrame(() => el.removeAttribute("popover"))
          }}
          onDoubleClick={expand}
          onPlay={() => setPaused(false)}
          onPause={() => setPaused(true)}
          onEnded={() => setPaused(true)}
          onLoadedMetadata={(event) => {
            const el = event.currentTarget
            setPaused(el.paused)
            props.onInfo({
              width: el.videoWidth,
              height: el.videoHeight,
              duration: el.duration,
            })
            measure()
          }}
          onLoadedData={() => setLoadedUrl(url)}
        />
        {loadedUrl !== url && <MediaLoading />}
        <button
          type="button"
          data-slot="artifact-video-fullscreen"
          aria-label={ctx.t("view.fullscreen")}
          title={ctx.t("view.fullscreen")}
          onClick={expand}
          style={
            box.ready
              ? {
                  left: `${box.left}px`,
                  top: `${box.top}px`,
                }
              : {
                  right: "72px",
                  bottom: "48px",
                }
          }
          className={clsx({
            "absolute z-10 flex size-12 items-center justify-center transition-opacity focus-visible:opacity-100 focus-visible:outline-none": true,
            "opacity-100": controlsVisible(),
            "pointer-events-none opacity-0": !controlsVisible(),
          })}
        >
          <span className="flex size-9 items-center justify-center rounded-full transition-colors">
            <Icon name="outline-expand" size="normal" />
          </span>
        </button>
      </div>
    </div>
  )
}
function ArtifactAudio(props: MediaProps) {
  const url = createMediaUrl(() => props.content)
  return (
    <div data-slot="artifact-stage" className="relative min-h-0 flex-1 overflow-auto">
      <div className="absolute inset-0 flex items-center justify-center p-6">
        <div className="flex w-full max-w-lg flex-col items-center gap-5 rounded-xl bg-v2-background-bg-base px-8 py-8 shadow-[var(--v2-elevation-raised)]">
          <div className="flex size-14 items-center justify-center rounded-full bg-v2-background-bg-layer-02">
            <FileIcon
              node={{
                path: props.path,
                type: "file",
              }}
              mono
              className="size-7 text-v2-icon-icon-muted"
            />
          </div>
          <div className="max-w-full truncate text-14-medium text-text-strong">{getFilename(props.path)}</div>
          <audio
            className="w-full"
            onError={() => props.onError()}
            controls
            preload="metadata"
            src={url}
            onLoadedMetadata={(event) =>
              props.onInfo({
                duration: event.currentTarget.duration,
              })
            }
          />
        </div>
      </div>
    </div>
  )
}
function ArtifactFrame(props: { path: string; content: FileContent; kind: "pdf" | "html" }) {
  const url = createMediaUrl(() => props.content)
  // PDF Open Parameters: start with the thumbnail pane closed and the page fitted to the pane width.
  const src = () => (props.kind === "pdf" ? `${url}#navpanes=0&view=FitH` : url)
  return (
    <iframe
      className="block h-full w-full flex-1 border-0 bg-white"
      title={getFilename(props.path)}
      src={src()}
      // The PDF viewer is Chromium's own and does not run in a sandboxed frame. HTML runs as an
      // opaque origin: no app storage, cookies, or credentialed requests reach it.
      sandbox={props.kind === "html" ? "allow-scripts allow-popups allow-forms allow-modals" : undefined}
      referrerPolicy="no-referrer"
    />
  )
}
function ArtifactMarkdown(props: { session: MountedSession; path: string; text: string; cacheKey?: string }) {
  const ctx = usePlugin()
  const links = ctx.links
  const parent = useMarkdown()
  // getDirectory yields "/" for a root-level file, which would make relative links absolute.
  const dir = props.path.includes("/") || props.path.includes("\\") ? getDirectory(props.path) : ""
  // Absolute references bypass the file's directory; relative ones resolve against it.
  const resolve = (href: string) => (/^([a-z]:)?\//i.test(href) ? href : (resolveArtifactPath(dir, href) ?? href))
  const split = useMemo(() => splitFrontmatter(props.text), [props.text])
  return (
    <MarkdownProvider
      readImage={(src, signal) => parent?.readImage?.(resolve(src), signal) ?? Promise.resolve(undefined)}
      openLocalFile={(href) =>
        void links.open({
          href,
          base: dir,
          session: props.session,
        })
      }
      localFileExists={(href) =>
        (() =>
          links.exists({
            href,
            base: dir,
            session: props.session,
          }))()
      }
    >
      <div data-slot="artifact-markdown-page" data-component="document-surface">
        <div data-slot="artifact-markdown-content">
          {split.properties && <ArtifactProperties properties={split.properties} />}
          <Markdown text={split.body} cacheKey={props.cacheKey} />
        </div>
      </div>
    </MarkdownProvider>
  )
}
function ArtifactProperties(props: { properties: FrontmatterProperty[] }) {
  const ctx = usePlugin()
  const [expanded, setExpanded] = useState(false)
  // Long frontmatter shows its first entries until the reader asks for the rest.
  const shown = () => (expanded || props.properties.length <= 8 ? props.properties : props.properties.slice(0, 6))
  return (
    <div data-slot="artifact-properties">
      <dl aria-label={ctx.t("view.properties")}>
        {shown().map((property) => (
          <>
            <dt>{property.key}</dt>
            <dd data-code={property.code ? "" : undefined}>{property.value}</dd>
          </>
        ))}
      </dl>
      {shown().length < props.properties.length && (
        <button type="button" data-slot="artifact-properties-more" onClick={() => setExpanded(true)}>
          {ctx.t("view.properties.showAll", {
            count: props.properties.length,
          })}
        </button>
      )}
    </div>
  )
}

/** Mermaid sources render through the same fenced-block pipeline the timeline uses. */
function ArtifactMermaid(props: { text: string; cacheKey?: string }) {
  const [view, setView] = useState(() => ({
    zoom: 1,
    width: 0,
  }))
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  useResizeObserver(
    () => [scroller],
    () => {
      if (!scroller) return
      setView((view) =>
        produce(view, (draft) => {
          draft.width = scroller.clientWidth
        }),
      )
    },
  )
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={setScroller} className="min-h-0 flex-1 overflow-auto" data-scrollable>
        <div className="grid min-h-full w-max min-w-full place-items-center">
          <div
            data-slot="artifact-diagram"
            style={{
              width: `${Math.min(view.width, 896)}px`,
              zoom: view.zoom,
            }}
          >
            <Markdown text={`\`\`\`mermaid\n${props.text}\n\`\`\``} cacheKey={props.cacheKey} />
          </div>
        </div>
      </div>
      <PreviewControls
        disabled={view.width === 0}
        zoomInDisabled={view.zoom >= 4}
        zoomOutDisabled={view.zoom <= 0.25}
        onZoomIn={() =>
          setView((view) =>
            produce(view, (draft) => {
              draft.zoom = Math.min(4, view.zoom * 1.25)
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
            top: 0,
            left: 0,
          })
        }}
      />
    </div>
  )
}
function ArtifactTable(props: { parsed: ReturnType<typeof parseDelimited> }) {
  const ctx = usePlugin()
  const controller = new AbortController()
  useEffect(() => {
    return () => controller.abort()
  }, [])
  const parsed = () => props.parsed
  // Pad the header to the widest row so no data column is dropped.
  const header = () =>
    Array.from(
      {
        length: parsed().columns,
      },
      (_, index) => parsed().rows[0]?.[index] ?? "",
    )
  const body = () => parsed().rows.slice(1)
  const copy = (text: string) => {
    // Read the parsed value, not the ellipsized presentation, including embedded tabs and newlines.
    void ctx.system.copy(text).catch(() => {
      if (!controller.signal.aborted)
        showToast({
          variant: "error",
          title: ctx.t("view.table.copyFailed"),
        })
    })
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto" data-scrollable>
      <table data-slot="artifact-table" className="min-w-full text-13-regular text-text-base">
        <thead>
          <tr>
            {header().map((cell) => (
              <th scope="col">
                <span data-slot="artifact-table-cell-text">{cell}</span>
                <IconButton
                  data-slot="artifact-table-copy"
                  variant="ghost-muted"
                  size="small"
                  icon={<Icon name="outline-copy" size="normal" />}
                  aria-label={ctx.t("view.table.copyCell")}
                  title={ctx.t("view.table.copyCell")}
                  onClick={() => copy(cell)}
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body().map((row, index) => (
            <tr key={index}>
              {header().map((_, column) => (
                <td key={column}>
                  <span data-slot="artifact-table-cell-text">{row[column] ?? ""}</span>
                  <IconButton
                    data-slot="artifact-table-copy"
                    variant="ghost-muted"
                    size="small"
                    icon={<Icon name="outline-copy" size="normal" />}
                    aria-label={ctx.t("view.table.copyCell")}
                    title={ctx.t("view.table.copyCell")}
                    onClick={() => copy(row[column] ?? "")}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {parsed().total > parsed().rows.length && (
        <div className="px-4 py-3 text-12-regular text-text-weak">
          {ctx.t("view.table.truncated", {
            shown: parsed().rows.length - 1,
            total: parsed().total - 1,
          })}
        </div>
      )}
    </div>
  )
}
const specimenSizes = [12, 16, 24, 40, 64]
function ArtifactFont(props: { path: string; content: FileContent }) {
  const ctx = usePlugin()
  const url = createMediaUrl(() => props.content)
  const family = useMemo(() => `artifact-${Math.random().toString(36).slice(2)}`, [])

  // The document's font set holds the face while it shows.
  useKeyed(
    () => url,
    (source) => {
      const face = new FontFace(family, `url(${source})`)
      document.fonts.add(face)
      void face.load().catch(() => undefined)
      return () => document.fonts.delete(face)
    },
  )
  return (
    <div
      data-slot="artifact-document-stage"
      data-kind="font"
      data-document-surface-inset
      data-document-surface-scrollport
      data-document-surface-column
      className="min-h-0 flex-1 overflow-auto"
      data-scrollable
    >
      <div
        data-component="document-surface"
        className="flex min-h-full w-full flex-col gap-6 px-8 py-8"
        style={{
          fontFamily: `"${family}"`,
        }}
      >
        <div
          className="text-text-strong"
          style={{
            fontSize: "56px",
            lineHeight: "1.1",
          }}
        >
          {getFilename(props.path).replace(/\.[^.]+$/, "")}
        </div>
        <div
          className="break-all text-text-base"
          style={{
            fontSize: "22px",
            lineHeight: "1.4",
          }}
        >
          ABCDEFGHIJKLMNOPQRSTUVWXYZ
          <br />
          abcdefghijklmnopqrstuvwxyz
          <br />
          0123456789 !?&@#%(){}[]
        </div>
        <div className="flex flex-col gap-3 border-t border-v2-border-border-muted pt-6">
          {specimenSizes.map((size) => (
            <div className="flex items-baseline gap-4">
              <span
                className="w-8 shrink-0 text-12-regular text-text-faint tabular-nums"
                style={{
                  fontFamily: "var(--font-family-mono)",
                }}
              >
                {size}
              </span>
              <span
                className="text-text-base"
                style={{
                  fontSize: `${size}px`,
                  lineHeight: "1.25",
                }}
              >
                {ctx.t("view.fontSample")}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * Hands a file to a plugin's viewer, decoding its bytes once per loaded content; the viewer owns them, and may move
 * their buffer to a worker. Bytes the viewer rejects, and a viewer that throws, show the binary placeholder in this
 * area alone rather than the whole file panel failing.
 */
function ArtifactViewer(props: {
  viewer: FileViewer
  path: string
  size: string
  content: FileContent
  onDetails: (details: readonly string[]) => void
  onError: (reason?: string) => void
}) {
  // Checked together, so the check only ever reads bytes freshly decoded, never ones the viewer has moved away.
  // 内容重载后是新对象；冻结首渲染会让查看器永远拿着上一次的字节。
  const decoded = useMemo(() => {
    const bytes = bytesFromContent(props.content)
    return {
      bytes,
      problem: props.viewer.problem?.(bytes),
    }
  }, [props.content, props.viewer])
  return !decoded.problem ? (
    <ErrorBoundary
      fallback={() => {
        // Fails the file as a rejection does: its details leave the toolbar, and a reloaded file mounts a new viewer.
        props.onError()
        return <ArtifactBinary path={props.path} size={props.size} />
      }}
    >
      {createElement(props.viewer.View, {
        bytes: decoded.bytes,
        onDetails: props.onDetails,
        onError: props.onError,
      })}
    </ErrorBoundary>
  ) : (
    <ArtifactBinary path={props.path} size={props.size} reason={decoded.problem} />
  )
}
function ArtifactBinary(props: { path: string; size: string; reason?: string }) {
  const ctx = usePlugin()
  return (
    <div data-slot="artifact-stage" className="relative min-h-0 flex-1">
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
        <FileIcon
          node={{
            path: props.path,
            type: "file",
          }}
          className="size-8 text-text-weak"
        />
        <div className="text-14-medium text-text-strong">{getFilename(props.path)}</div>
        <div className="text-13-regular text-text-weak">
          {ctx.t("view.binary", {
            size: props.size,
          })}
        </div>
        {props.reason && <div className="text-13-regular text-text-weak">{props.reason}</div>}
      </div>
    </div>
  )
}
