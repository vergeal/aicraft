/** @jsxImportSource react */
import type { PresentationFileContent } from "../file-presentation"
import { JSX, useEffect, useMemo } from "react"
import { createStore } from "@aicraft/ui/react"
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
function mediaValue(cfg: FileMediaOptions, mode: "image" | "audio") {
  if (cfg.current !== undefined) return cfg.current
  if (mode === "image") return cfg.after ?? cfg.before
  return cfg.after ?? cfg.before
}
export function FileMedia(props: { media?: FileMediaOptions; fallback: () => JSX.Element }) {
  const i18n = useI18n()
  const [remote, setRemote] = createStore<{
    key?: string
    loading?: boolean
    error?: boolean
    src?: string
    mime?: string
  }>({})
  const cfg = () => props.media
  const kind = useMemo(() => {
    const media = cfg()
    if (!media || media.mode === "off") return
    return mediaKindFromPath(media.path)
  }, [])
  const isBinary = useMemo(() => {
    const media = cfg()
    if (!media || media.mode === "off") return false
    if (kind) return false
    return isBinaryContent(media.current)
  }, [kind])
  const onLoad = () => props.media?.onLoad?.()
  const deleted = useMemo(() => {
    const media = cfg()
    const k = kind
    if (!media || !k) return false
    if (media.deleted) return true
    if (k === "svg") return false
    if (media.current !== undefined) return false
    return !hasMediaValue(media.after) && hasMediaValue(media.before)
  }, [kind])
  const direct = useMemo(() => {
    const media = cfg()
    const k = kind
    if (!media || (k !== "image" && k !== "audio")) return
    return dataUrlFromMediaValue(mediaValue(media, k), k)
  }, [kind])
  const request = useMemo(() => {
    const media = cfg()
    const k = kind
    if (!media || (k !== "image" && k !== "audio")) return
    if (media.current !== undefined) return
    if (deleted) return
    if (direct) return
    if (!media.path || !media.readFile) return
    return {
      key: `${k}:${media.path}`,
      kind: k,
      path: media.path,
      readFile: media.readFile,
      onError: media.onError,
    }
  }, [kind, deleted, direct])
  useEffect(() => {
    const input = request
    if (!input) {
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

    // Keep the previous media visible while re-reading the same file (e.g. a vcs
    // diff refresh); only a key change resets to the loading placeholder.
    if ((() => remote.key)() === input.key)
      setRemote({
        loading: true,
        error: false,
      })
    else
      setRemote({
        key: input.key,
        loading: true,
        error: false,
        src: undefined,
        mime: undefined,
      })
    void input.readFile(input.path).then(
      (result) => {
        if (!active) return
        const src = dataUrlFromMediaValue(result, input.kind)
        if (!src) {
          input.onError?.({
            kind: input.kind,
          })
          setRemote({
            key: input.key,
            loading: false,
            error: true,
            src: undefined,
            mime: undefined,
          })
          return
        }
        setRemote({
          key: input.key,
          loading: false,
          error: false,
          src,
          mime: input.kind === "audio" ? normalizeMimeType(result?.mimeType) : undefined,
        })
      },
      () => {
        if (!active) return
        input.onError?.({
          kind: input.kind,
        })
        setRemote({
          key: input.key,
          loading: false,
          error: true,
          src: undefined,
          mime: undefined,
        })
      },
    )
    useEffect(() => {
      return () => {
        active = false
      }
    }, [])
  }, [request])
  const src = useMemo(() => {
    const input = request
    if (!input || remote.key !== input.key || remote.error) return direct
    return direct ?? remote.src
  }, [request, direct])
  const status = useMemo(() => {
    if (direct) return "ready" as const
    const input = request
    if (!input) return "idle" as const
    if (remote.key !== input.key || remote.loading) return "loading" as const
    if (remote.error) return "error" as const
    if (src) return "ready" as const
    return "idle" as const
  }, [direct, request, src])
  const audioMime = useMemo(() => {
    const input = request
    if (!input || remote.key !== input.key) return
    return remote.mime
  }, [request])
  const svgSource = useMemo(() => {
    const media = cfg()
    if (!media || kind !== "svg") return
    return svgTextFromValue(media.current)
  }, [kind])
  const svgSrc = useMemo(() => {
    const media = cfg()
    if (!media || kind !== "svg") return
    return dataUrlFromMediaValue(media.current, "svg")
  }, [kind])
  const svgInvalid = useMemo(() => {
    const media = cfg()
    if (!media || kind !== "svg") return
    if (svgSource !== undefined) return
    if (!hasMediaValue(media.current)) return
    return [media.path, media.current] as const
  }, [kind, svgSource])
  useEffect(
    on(
      svgInvalid,
      (value) => {
        if (!value) return
        cfg()?.onError?.({
          kind: "svg",
        })
      },
      {
        defer: true,
      },
    ),
  )
  const kindLabel = (value: "image" | "audio") =>
    i18n.t(value === "image" ? "ui.fileMedia.kind.image" : "ui.fileMedia.kind.audio")
  return kind === "image" || kind === "audio" ? (
    src ? (
      (() => {
        const k = kind
        if (k !== "image" && k !== "audio") return props.fallback()
        if (k === "image") {
          return (
            <div className="flex justify-center bg-background-stronger px-6 py-4">
              <img
                src={src}
                alt={cfg()?.path}
                className="max-h-[60vh] max-w-full rounded border border-v2-border-border-base bg-background-base object-contain"
                onLoad={onLoad}
              />
            </div>
          )
        }
        return (
          <div className="flex justify-center bg-background-stronger px-6 py-4">
            <audio className="w-full max-w-xl" controls preload="metadata" onLoadedMetadata={onLoad}>
              <source src={src} type={audioMime} />
            </audio>
          </div>
        )
      })()
    ) : (
      (() => {
        const media = cfg()
        const k = kind
        if (!media || (k !== "image" && k !== "audio")) return props.fallback()
        const label = kindLabel(k)
        if (deleted) {
          return (
            <div className="flex min-h-40 items-center justify-center px-6 py-4 text-center text-v2-text-text-faint">
              {i18n.t("ui.fileMedia.state.removed", {
                kind: label,
              })}
            </div>
          )
        }
        if (status === "loading") {
          return (
            <div className="flex min-h-40 items-center justify-center px-6 py-4 text-center text-v2-text-text-faint">
              {i18n.t("ui.fileMedia.state.loading", {
                kind: label,
              })}
            </div>
          )
        }
        if (status === "error") {
          return (
            <div className="flex min-h-40 items-center justify-center px-6 py-4 text-center text-v2-text-text-faint">
              {i18n.t("ui.fileMedia.state.error", {
                kind: label,
              })}
            </div>
          )
        }
        return (
          <div className="flex min-h-40 items-center justify-center px-6 py-4 text-center text-v2-text-text-faint">
            {i18n.t("ui.fileMedia.state.unavailable", {
              kind: label,
            })}
          </div>
        )
      })()
    )
  ) : kind === "svg" ? (
    (() => {
      if (svgSource === undefined && svgSrc == null) return props.fallback()
      return (
        <div className="flex flex-col gap-4 px-6 py-4">
          {svgSource !== undefined && props.fallback()}
          {svgSrc && (
            <div className="flex justify-center">
              <img
                src={svgSrc}
                alt={cfg()?.path}
                className="max-h-[60vh] max-w-full rounded border border-v2-border-border-base bg-background-base object-contain"
                onLoad={onLoad}
              />
            </div>
          )}
        </div>
      )
    })()
  ) : isBinary ? (
    <div className="flex min-h-56 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <div className="text-14-semibold text-v2-text-text-base">
        {cfg()?.path?.split("/").pop() ?? i18n.t("ui.fileMedia.binary.title")}
      </div>
      <div className="text-14-regular text-v2-text-text-faint">
        {(() => {
          const path = cfg()?.path
          if (!path) return i18n.t("ui.fileMedia.binary.description.default")
          return i18n.t("ui.fileMedia.binary.description.path", {
            path,
          })
        })()}
      </div>
    </div>
  ) : (
    props.fallback()
  )
}
