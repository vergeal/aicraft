/** @jsxImportSource react */
import type { PresentationFileContent } from "../file-presentation"
import { JSX, useEffect, useMemo, useState } from "react"
import { useI18n } from "@aicraft/ui/context/i18n"
import {
  dataUrlFromMediaValue,
  hasMediaValue,
  isBinaryContent,
  mediaKindFromPath,
  normalizeMimeType,
  svgTextFromValue,
} from "../pierre/media"

export type FileMediaOptions = {
  mode?: "auto" | "off"
  path?: string
  current?: unknown
  before?: unknown
  after?: unknown
  deleted?: boolean
  readFile?: (path: string) => Promise<PresentationFileContent | undefined>
  onLoad?: () => void
  onError?: (ctx: { kind: "image" | "audio" | "svg" }) => void
}

/** The bytes a media block renders: the current value, else the after/before half of a diff. */
function mediaValue(cfg: FileMediaOptions, mode: "image" | "audio") {
  if (cfg.current !== undefined) return cfg.current
  if (mode === "image") return cfg.after ?? cfg.before
  return cfg.after ?? cfg.before
}

type Remote = {
  key?: string
  loading?: boolean
  error?: boolean
  src?: string
  mime?: string
}

/** Reads a file's media over `readFile` when neither value nor diff half carries it. */
export function FileMedia(props: { media?: FileMediaOptions; fallback: () => JSX.Element }) {
  const i18n = useI18n()
  const [remote, setRemote] = useState<Remote>({})
  const media = props.media
  const kind = useMemo(() => {
    if (!media || media.mode === "off") return
    return mediaKindFromPath(media.path)
  }, [media])
  const isBinary = useMemo(() => {
    if (!media || media.mode === "off") return false
    if (kind) return false
    return isBinaryContent(media.current)
  }, [media, kind])
  const onLoad = () => media?.onLoad?.()
  const deleted = useMemo(() => {
    if (!media || !kind) return false
    if (media.deleted) return true
    if (kind === "svg") return false
    if (media.current !== undefined) return false
    return !hasMediaValue(media.after) && hasMediaValue(media.before)
  }, [media, kind])
  const direct = useMemo(() => {
    if (!media || (kind !== "image" && kind !== "audio")) return
    return dataUrlFromMediaValue(mediaValue(media, kind), kind)
  }, [media, kind])
  const request = useMemo(() => {
    if (!media || (kind !== "image" && kind !== "audio")) return
    if (media.current !== undefined) return
    if (deleted) return
    if (direct) return
    if (!media.path || !media.readFile) return
    return {
      key: `${kind}:${media.path}`,
      kind,
      path: media.path,
      readFile: media.readFile,
      onError: media.onError,
    }
  }, [media, kind, deleted, direct])
  // A read is reported against the key it started for, so a stale response cannot overwrite the current file's media.
  useEffect(() => {
    if (!request) {
      setRemote({
        key: undefined,
        loading: false,
        error: false,
        src: undefined,
        mime: undefined,
      })
      return
    }
    let active = true
    // Keep the previous media visible while re-reading the same file (e.g. a vcs diff refresh); only a key change
    // resets to the loading placeholder.
    setRemote((current) =>
      current.key === request.key
        ? {
            ...current,
            loading: true,
            error: false,
          }
        : {
            key: request.key,
            loading: true,
            error: false,
            src: undefined,
            mime: undefined,
          },
    )
    void request.readFile(request.path).then(
      (result) => {
        if (!active) return
        const src = dataUrlFromMediaValue(result, request.kind)
        if (!src) {
          request.onError?.({
            kind: request.kind,
          })
          setRemote({
            key: request.key,
            loading: false,
            error: true,
            src: undefined,
            mime: undefined,
          })
          return
        }
        setRemote({
          key: request.key,
          loading: false,
          error: false,
          src,
          mime: request.kind === "audio" ? normalizeMimeType(result?.mimeType) : undefined,
        })
      },
      () => {
        if (!active) return
        request.onError?.({
          kind: request.kind,
        })
        setRemote({
          key: request.key,
          loading: false,
          error: true,
          src: undefined,
          mime: undefined,
        })
      },
    )
    return () => {
      active = false
    }
  }, [request])
  const src = useMemo(() => {
    if (!request || remote.key !== request.key || remote.error) return direct
    return direct ?? remote.src
  }, [request, direct, remote])
  const status = useMemo(() => {
    if (direct) return "ready" as const
    if (!request) return "idle" as const
    if (remote.key !== request.key || remote.loading) return "loading" as const
    if (remote.error) return "error" as const
    if (src) return "ready" as const
    return "idle" as const
  }, [direct, request, src, remote])
  const audioMime = useMemo(() => {
    if (!request || remote.key !== request.key) return
    return remote.mime
  }, [request, remote])
  const svgSource = useMemo(() => {
    if (!media || kind !== "svg") return
    return svgTextFromValue(media.current)
  }, [media, kind])
  const svgSrc = useMemo(() => {
    if (!media || kind !== "svg") return
    return dataUrlFromMediaValue(media.current, "svg")
  }, [media, kind])
  const svgInvalid = useMemo(() => {
    if (!media || kind !== "svg") return
    if (svgSource !== undefined) return
    if (!hasMediaValue(media.current)) return
    return [media.path, media.current] as const
  }, [media, kind, svgSource])
  // An SVG that carries bytes but cannot be read as text cannot render either; report it once per value.
  const onError = media?.onError
  useEffect(() => {
    if (!svgInvalid) return
    onError?.({
      kind: "svg",
    })
  }, [svgInvalid, onError])
  const kindLabel = (value: "image" | "audio") =>
    i18n.t(value === "image" ? "ui.fileMedia.kind.image" : "ui.fileMedia.kind.audio")

  if (kind === "image" || kind === "audio") {
    if (!src) {
      const label = kindLabel(kind)
      return (
        <div className="flex min-h-40 items-center justify-center px-6 py-4 text-center text-v2-text-text-faint">
          {deleted
            ? i18n.t("ui.fileMedia.state.removed", { kind: label })
            : status === "loading"
              ? i18n.t("ui.fileMedia.state.loading", { kind: label })
              : status === "error"
                ? i18n.t("ui.fileMedia.state.error", { kind: label })
                : i18n.t("ui.fileMedia.state.unavailable", { kind: label })}
        </div>
      )
    }
    return kind === "image" ? (
      <div className="flex justify-center bg-background-stronger px-6 py-4">
        <img
          src={src}
          alt={media?.path}
          className="max-h-[60vh] max-w-full rounded border border-v2-border-border-base bg-background-base object-contain"
          onLoad={onLoad}
        />
      </div>
    ) : (
      <div className="flex justify-center bg-background-stronger px-6 py-4">
        <audio className="w-full max-w-xl" controls preload="metadata" onLoadedMetadata={onLoad}>
          <source src={src} type={audioMime} />
        </audio>
      </div>
    )
  }

  if (kind === "svg") {
    if (svgSource === undefined && svgSrc == null) return props.fallback()
    return (
      <div className="flex flex-col gap-4 px-6 py-4">
        {svgSource !== undefined && props.fallback()}
        {svgSrc && (
          <div className="flex justify-center">
            <img
              src={svgSrc}
              alt={media?.path}
              className="max-h-[60vh] max-w-full rounded border border-v2-border-border-base bg-background-base object-contain"
              onLoad={onLoad}
            />
          </div>
        )}
      </div>
    )
  }

  if (isBinary) {
    const path = media?.path
    return (
      <div className="flex min-h-56 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
        <div className="text-14-semibold text-v2-text-text-base">
          {path?.split("/").pop() ?? i18n.t("ui.fileMedia.binary.title")}
        </div>
        <div className="text-14-regular text-v2-text-text-faint">
          {path
            ? i18n.t("ui.fileMedia.binary.description.path", { path })
            : i18n.t("ui.fileMedia.binary.description.default")}
        </div>
      </div>
    )
  }

  return props.fallback()
}
