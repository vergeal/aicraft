/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { Markdown } from "@aicraft/session-ui/markdown"
import { MarkdownProvider } from "@aicraft/session-ui/context/markdown"
import { useEffect, useRef } from "react"
import { useLanguage } from "@/runtime/i18n/language"
import { trapModalTab } from "./bits"
import { useWorkspace } from "./context"
import {
  fileName,
  fileChunks,
  fileFolder,
  fileType,
  formatBytes,
  formatWhen,
  fileUpdatedAt,
  statusLabelKey,
  fileStatus,
  typeLabelKey,
} from "./format"
import type { MenuItem } from "./state"

/**
 * One document reads in a drawer over the list it came from: the library keeps its place, and
 * closing the drawer returns to exactly what was open before.
 */
export function DocView() {
  const ws = useWorkspace()
  // The navigation state is an external store; each rendered field is read
  // through a selector so a change repaints this view.
  const ui = {
    libraryID: ws.ui.useStore((state) => state.libraryID),
    docPath: ws.ui.useStore((state) => state.docPath),
  }
  const language = useLanguage()
  const panel = useRef<HTMLElement | null>(null)
  // The element that had focus before the drawer opened, so closing it hands focus back.
  const opener = useRef<HTMLElement | undefined>(undefined)
  const library = () => {
    const id = ui.libraryID
    return id ? ws.knowledge.libraries.get(id) : undefined
  }
  const file = () => {
    const lib = library()
    const path = ui.docPath
    return path ? lib?.files.find((entry) => entry.path === path) : undefined
  }
  useEffect(() => {
    if (ui.docPath) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
      queueMicrotask(() => panel.current?.focus())
      return
    }
    opener.current?.focus()
    opener.current = undefined
  }, [ui.docPath])
  const close = () => ws.ui.closeDoc()
  const retry = async () => {
    const lib = library()
    const entry = file()
    if (!lib || !entry) return
    ws.knowledge.libraries.patchFile(lib.id, entry.path, {
      processing: {
        status: "pending",
        progress: 0,
        at: Date.now(),
      },
    })
    ws.knowledge.openLibrary(lib)
    await ws.knowledge.runImport([entry.source || entry.path])
  }
  const download = async () => {
    const lib = library()
    const entry = file()
    if (!lib || !entry) return
    const saved = await ws.data.exportText(lib.id, entry.path, fileName(entry))
    if (!saved) ws.ui.notify(language.t("knowledge.workspace.toast.downloadFailed"))
  }
  const more = (event: React.MouseEvent<HTMLButtonElement>) => {
    const lib = library()
    const entry = file()
    if (!lib || !entry) return
    if (!(event.currentTarget instanceof HTMLElement)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const items: MenuItem[] = [
      {
        label: language.t("knowledge.workspace.menu.rename"),
        icon: "edit",
        onSelect: () =>
          ws.ui.openDialog({
            type: "rename-file",
            libraryID: lib.id,
            path: entry.path,
          }),
      },
      {
        label: language.t("knowledge.workspace.menu.move"),
        icon: "folder",
        onSelect: () =>
          ws.ui.openDialog({
            type: "move",
            libraryID: lib.id,
            paths: [entry.path],
          }),
      },
      {
        label: language.t(entry.favorite ? "knowledge.workspace.menu.unfavorite" : "knowledge.workspace.menu.favorite"),
        icon: "pin",
        onSelect: () => {
          ws.knowledge.libraries.setFileFavorite(lib.id, entry.path, !entry.favorite)
          ws.ui.notify(
            language.t(entry.favorite ? "knowledge.workspace.toast.unfavorite" : "knowledge.workspace.toast.favorite", {
              name: fileName(entry),
            }),
          )
        },
      },
      {
        label: language.t("knowledge.workspace.menu.reveal"),
        icon: "outline-square-arrow",
        onSelect: () => void ws.data.reveal(entry.path, entry.source),
      },
      {
        separator: true,
      },
      {
        label: language.t("knowledge.workspace.menu.trash"),
        icon: "outline-trash",
        danger: true,
        onSelect: () =>
          ws.ui.openDialog({
            type: "confirm-delete",
            libraryID: lib.id,
            paths: [entry.path],
          }),
      },
    ]
    ws.ui.openMenu({
      x: rect.right,
      y: rect.bottom + 4,
      items,
    })
  }
  // The drawer only renders for a file, so read it once and narrow on that.
  const current = file()
  return (
    current && (
      <>
        <div className="kb-scrim" data-open="" onClick={close} />
        <aside
          className="kb-drawer"
          data-open=""
          role="dialog"
          aria-modal="true"
          aria-label={fileName(current)}
          tabIndex={-1}
          ref={panel}
          onKeyDown={(event) => trapModalTab(event, panel.current)}
        >
          <header className="kb-drawer-head">
            <div className="kb-drawer-title">
              <h2>{fileName(current)}</h2>
              <p>
                {library()?.name}
                {` › ${fileFolder(current) || language.t("knowledge.workspace.dialog.root")}，`}
                {language.t(typeLabelKey(fileType(current)))}
                {`，${formatBytes(current.size)}，`}
                {language.plural("knowledge.workspace.chunks", fileChunks(current), {
                  count: fileChunks(current),
                })}
              </p>
            </div>
            <button
              className="kb-icon-btn"
              type="button"
              aria-label={language.t("knowledge.workspace.dialog.close")}
              onClick={close}
            >
              <Icon name="close" className="ico" />
            </button>
          </header>

          <div className="kb-drawer-body" data-scrollable>
            {ws.knowledge.preview.status !== "loading" ? (
              ws.knowledge.preview.status === "failed" ? (
                <p className="kb-doc-error">
                  {language.t("knowledge.workspace.doc.failed", {
                    message: ws.knowledge.previewMessage(),
                  })}
                </p>
              ) : (
                <article className="kb-article">
                  <MarkdownProvider>
                    <Markdown text={ws.knowledge.previewText()} cacheKey={current.path} />
                  </MarkdownProvider>
                </article>
              )
            ) : (
              <div className="kb-doc-loading">
                <Loader className="size-4" />
                {language.t("knowledge.workspace.doc.loading")}
              </div>
            )}
          </div>

          <footer className="kb-drawer-foot">
            <span className="kb-foot-note">
              {language.t(statusLabelKey(fileStatus(current)))}
              {`，`}
              {language.t("knowledge.workspace.doc.updated", {
                time: formatWhen(fileUpdatedAt(current), language),
              })}
            </span>
            <button
              className="kb-icon-btn"
              type="button"
              aria-pressed={Boolean(current.favorite) ? "true" : "false"}
              aria-label={language.t(
                current.favorite ? "knowledge.workspace.menu.unfavorite" : "knowledge.workspace.menu.favorite",
              )}
              onClick={() => {
                const lib = library()
                if (!lib) return
                ws.knowledge.libraries.setFileFavorite(lib.id, current.path, !current.favorite)
              }}
            >
              <Icon name="pin" className="ico ico-sm" />
            </button>
            <button
              className="kb-icon-btn"
              type="button"
              aria-label={language.t("knowledge.workspace.doc.reprocess")}
              onClick={() => void retry()}
            >
              <Icon name="refresh" className="ico ico-sm" />
            </button>
            <button className="kb-neutral" type="button" onClick={() => void download()}>
              {language.t("knowledge.workspace.doc.download")}
            </button>
            <button
              className="kb-icon-btn"
              type="button"
              aria-label={language.t("knowledge.workspace.doc.more")}
              onClick={more}
            >
              <Icon name="outline-dots" className="ico" />
            </button>
          </footer>
        </aside>
      </>
    )
  )
}
