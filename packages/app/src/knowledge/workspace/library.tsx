import type * as React from "react";
/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useEffect } from "react"
import { knowledgeImports } from "../import-status"
import type { KnowledgeFileStatus } from "../store"
import { FileStatus, View } from "./bits"
import { useWorkspace } from "./context"
import {
  FILE_TYPE_GROUPS,
  fileChunks,
  fileFolder,
  fileStatus,
  fileType,
  fileName,
  fileUpdatedAt,
  formatBytes,
  formatWhen,
  libraryUpdatedAt,
  typeLabelKey,
  type FileTypeGroup,
} from "./format"
import type { FileStatusFilter, MenuItem } from "./state"
const ACTIVE_STATUSES: ReadonlyArray<KnowledgeFileStatus> = ["pending", "parsing", "indexing"]

/**
 * One library inside the prototype's page column: the documents as a single list, read through
 * the composition bar above them.
 */
export function LibraryView() {
  const ws = useWorkspace()
  // The navigation state is an external store, so each rendered field is read
  // through a selector: a plain `ui.x` read would freeze at the first
  // render.
  const ui = {
    libraryID: ws.ui.useStore((state) => state.libraryID),
    query: ws.ui.useStore((state) => state.query),
    folder: ws.ui.useStore((state) => state.folder),
    type: ws.ui.useStore((state) => state.type),
    status: ws.ui.useStore((state) => state.status),
    sort: ws.ui.useStore((state) => state.sort),
    selected: ws.ui.useStore((state) => state.selected),
  }
  const language = useLanguage()
  const platform = usePlatform()
  const library = () => {
    const id = ui.libraryID
    return id ? ws.knowledge.libraries.get(id) : undefined
  }
  // Derived every render: the open library's files arrive from desktop storage after the first render, and a memo
  // with an empty dependency list kept the document list empty for good.
  const own = (library()?.files ?? []).filter((file) => !file.deletedAt)
  const folders = (() => {
    const declared = library()?.folders ?? []
    const inferred = own.map(fileFolder).filter((folder) => folder.length > 0)
    return [...new Set([...declared, ...inferred])]
  })()
  const query = () => ui.query.trim().toLocaleLowerCase()
  const filtered = own
    .filter((file) => ui.folder === "all" || fileFolder(file) === ui.folder)
    .filter((file) => ui.type === "all" || fileType(file) === ui.type)
    .filter((file) => {
      const status = fileStatus(file)
      if (ui.status === "ready") return status === "ready"
      if (ui.status === "busy") return ACTIVE_STATUSES.includes(status)
      if (ui.status === "flag") return status === "failed"
      return true
    })
    .filter((file) => {
      const needle = query()
      return !needle || `${file.name}\n${file.path}`.toLocaleLowerCase().includes(needle)
    })
    .sort((left, right) => {
      if (ui.sort === "name") return fileName(left).localeCompare(fileName(right), "zh-Hans-CN")
      if (ui.sort === "size") return right.size - left.size
      return fileUpdatedAt(right) - fileUpdatedAt(left)
    })
  const chunks = own.reduce((total, file) => total + fileChunks(file), 0)
  const failed = own.filter((file) => fileStatus(file) === "failed").length
  const active = own.filter((file) => ACTIVE_STATUSES.includes(fileStatus(file))).length
  const ready = own.length - active - failed
  const importing = () => {
    const id = ui.libraryID
    return id ? knowledgeImports.get(id) : undefined
  }
  const filtersActive = () =>
    Boolean(ui.query) ||
    ui.type !== "all" ||
    ui.status !== "all" ||
    ui.folder !== "all"
  const ensureLibrary = () => {
    const current = library()
    if (current && ws.knowledge.library?.id !== current.id) ws.knowledge.openLibrary(current)
  }
  const upload = async (paths?: ReadonlyArray<string>) => {
    ensureLibrary()
    await ws.knowledge.runImport(paths)
  }
  const retry = async (path: string) => {
    const file = own.find((entry) => entry.path === path)
    if (!file) return
    ws.knowledge.libraries.patchFile(ui.libraryID!, path, {
      processing: {
        status: "pending",
        progress: 0,
        at: Date.now(),
      },
    })
    ws.ui.notify(
      language.t("knowledge.workspace.toast.requeued", {
        name: fileName(file),
      }),
    )
    await upload([file.source || file.path])
  }
  const exportFiles = async (paths: ReadonlyArray<string>) => {
    const lib = library()
    if (!lib) return
    const files = own.filter((file) => paths.includes(file.path))
    let text = ""
    for (const file of files) {
      const read = await platform
        .readKnowledgeFile?.({
          libraryID: lib.id,
          path: file.path,
        })
        .catch(() => undefined)
      text += `# ${fileName(file)}\n\n${read?.text ?? ""}\n\n`
    }
    if (!text) return
    const name = files.length === 1 ? fileName(files[0]) : lib.name
    await platform.saveFile?.(
      {
        defaultPath: `${name}.md`,
      },
      text,
    )
  }
  const fileMenu = (event: React.MouseEvent, path: string) => {
    event.stopPropagation()
    const lib = library()
    const file = own.find((entry) => entry.path === path)
    if (!lib || !file) return
    if (!(event.currentTarget instanceof HTMLElement)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const items: MenuItem[] = [
      {
        label: language.t("knowledge.workspace.menu.open"),
        icon: "file-document",
        onSelect: () => ws.openDocument(lib.id, path),
      },
      {
        label: language.t("knowledge.workspace.menu.rename"),
        icon: "edit",
        onSelect: () =>
          ws.ui.openDialog({
            type: "rename-file",
            libraryID: lib.id,
            path,
          }),
      },
      {
        label: language.t("knowledge.workspace.menu.move"),
        icon: "folder",
        onSelect: () =>
          ws.ui.openDialog({
            type: "move",
            libraryID: lib.id,
            paths: [path],
          }),
      },
      {
        label: language.t(file.favorite ? "knowledge.workspace.menu.unfavorite" : "knowledge.workspace.menu.favorite"),
        icon: "pin",
        onSelect: () => ws.knowledge.libraries.setFileFavorite(lib.id, path, !file.favorite),
      },
      {
        label: language.t("knowledge.workspace.menu.download"),
        icon: "outline-square-arrow",
        onSelect: () => void exportFiles([path]),
      },
      {
        label: language.t("knowledge.workspace.menu.reprocess"),
        icon: "refresh",
        onSelect: () => void retry(path),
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
            paths: [path],
          }),
      },
    ]
    ws.ui.openMenu({
      x: rect.right,
      y: rect.bottom + 4,
      items,
    })
  }
  const libraryMenu = (event: React.MouseEvent) => {
    const lib = library()
    if (!lib) return
    if (!(event.currentTarget instanceof HTMLElement)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const items: MenuItem[] = [
      {
        label: language.t("knowledge.workspace.menu.settings"),
        icon: "settings-gear",
        onSelect: () =>
          ws.ui.openDialog({
            type: "settings",
            libraryID: lib.id,
          }),
      },
      {
        label: language.t("knowledge.workspace.library.newFolder"),
        icon: "folder-plus",
        onSelect: () =>
          ws.ui.openDialog({
            type: "new-folder",
            libraryID: lib.id,
          }),
      },
      {
        label: language.t("knowledge.workspace.menu.rename"),
        icon: "edit",
        onSelect: () =>
          ws.ui.openDialog({
            type: "rename-library",
            libraryID: lib.id,
          }),
      },
      {
        label: language.t(lib.favorite ? "knowledge.workspace.menu.unfavorite" : "knowledge.workspace.menu.favorite"),
        icon: "pin",
        onSelect: () => {
          ws.knowledge.libraries.setFavorite(lib.id, !lib.favorite)
          ws.ui.notify(
            language.t(lib.favorite ? "knowledge.workspace.toast.unfavorite" : "knowledge.workspace.toast.favorite", {
              name: lib.name,
            }),
          )
        },
      },
      {
        separator: true,
      },
      {
        label: language.t("knowledge.workspace.menu.deleteLibrary"),
        icon: "outline-trash",
        danger: true,
        onSelect: () =>
          ws.ui.openDialog({
            type: "delete-library",
            libraryID: lib.id,
          }),
      },
    ]
    ws.ui.openMenu({
      x: rect.right,
      y: rect.bottom + 4,
      items,
    })
  }
  const sortMenu = (event: React.MouseEvent) => {
    if (!(event.currentTarget instanceof HTMLElement)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const options = ["updated", "name", "size"] as const
    ws.ui.openMenu({
      x: rect.left,
      y: rect.bottom + 4,
      items: options.map((option) => ({
        label: language.t(`knowledge.workspace.library.sort.${option}`),
        checked: ui.sort === option,
        onSelect: () => ws.ui.setStore("sort", option),
      })),
    })
  }
  const typeMenu = (event: React.MouseEvent) => {
    if (!(event.currentTarget instanceof HTMLElement)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const options: ReadonlyArray<FileTypeGroup | "all"> = ["all", ...FILE_TYPE_GROUPS]
    ws.ui.openMenu({
      x: rect.left,
      y: rect.bottom + 4,
      items: options.map((option) => ({
        label: language.t(option === "all" ? "knowledge.workspace.type.all" : typeLabelKey(option)),
        checked: ui.type === option,
        onSelect: () => ws.ui.setStore("type", option),
      })),
    })
  }
  const toggle = (path: string) => ws.ui.toggleSelected(path, !ui.selected.includes(path))
  const openFile = (event: React.MouseEvent, path: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) {
      toggle(path)
      return
    }
    const lib = library()
    if (!lib) return
    ws.openDocument(lib.id, path)
  }
  const drop = async (event: React.DragEvent) => {
    event.preventDefault()
    ws.ui.setDragging(false)
    const paths = [...(event.dataTransfer?.files ?? [])].flatMap((file) => {
      const path = platform.getPathForFile?.(file)
      return path ? [path] : []
    })
    if (!paths.length) return
    await upload(paths)
  }
  const statusLabel = (status: FileStatusFilter) => {
    if (status === "ready") return language.t("knowledge.workspace.status.ready")
    if (status === "busy") return language.t("knowledge.workspace.library.status.active")
    if (status === "flag") return language.t("knowledge.workspace.status.failed")
    return language.t("knowledge.workspace.collections.all")
  }
  const countOf = (status: FileStatusFilter) => {
    if (status === "ready") return ready
    if (status === "busy") return active
    if (status === "flag") return failed
    return own.length
  }
  const toneOf = (status: FileStatusFilter) => {
    if (status === "busy") return "busy"
    if (status === "flag") return "flag"
    return undefined
  }
  useEffect(() => {
    // Entering the library directly (or after a reload) still needs the desktop file list.
    const id = ui.libraryID
    if (!id) return
    const lib = ws.knowledge.libraries.get(id)
    if (!lib) return
    void ws.data.refreshLibrary(id).catch(() => undefined)
    // Opening another library has to read its files back too; mount-only left every later library unloaded.
  }, [ui.libraryID])
  const opened = library()
  // The library the page shows; a stale id renders the empty scroller below.
  return opened ? (
    <View name="library">
      <div
        className="kb-scroll"
        data-scrollable
        onDragOver={(event) => {
          if (!event.dataTransfer?.types.includes("Files")) return
          event.preventDefault()
          ws.ui.setDragging(true)
        }}
        onDragLeave={() => ws.ui.setDragging(false)}
        onDrop={(event) => void drop(event)}
      >
        <div className="kb-page">
          <button className="kb-back" type="button" onClick={() => ws.ui.closeLibrary()}>
            <Icon name="outline-arrow-left" className="ico ico-sm" />
            {language.t("knowledge.workspace.title")}
          </button>

          <header className="kb-head">
            <div>
              <h1>{opened.name}</h1>
              <p>{opened.summary || opened.description || language.t("knowledge.summary.empty")}</p>
            </div>
            <div className="kb-tools">
              <label className="kb-search">
                <Icon name="magnifying-glass" className="ico ico-sm" />
                <input
                  type="search"
                  placeholder={language.t("knowledge.workspace.library.search")}
                  aria-label={language.t("knowledge.workspace.library.search")}
                  autoComplete="off"
                  value={ui.query}
                  onInput={(event) => ws.ui.setStore("query", event.currentTarget.value)}
                />
              </label>
              <button className="kb-neutral" type="button" onClick={() => void upload()}>
                <Icon name="outline-square-arrow" className="ico ico-sm" />
                {language.t("knowledge.workspace.library.addFiles")}
              </button>
              <button
                className="kb-icon-btn"
                type="button"
                aria-label={language.t("knowledge.workspace.library.more")}
                onClick={libraryMenu}
              >
                <Icon name="outline-dots" className="ico" />
              </button>
            </div>
          </header>

          <p className="kb-meta">
            <span>
              {language.plural("knowledge.files", own.length, {
                count: own.length,
              })}
            </span>
            <span>
              {language.plural("knowledge.workspace.chunks", chunks, {
                count: chunks,
              })}
            </span>
            <span>
              {language.t("knowledge.workspace.library.meta.updated", {
                time: formatWhen(libraryUpdatedAt(opened), language),
              })}
            </span>
          </p>

          {own.length > 0 && (
            <div className="kb-breakdown">
              <div className="kb-meter" role="img" aria-label={language.t("knowledge.workspace.library.statusFilter")}>
                {ready > 0 && (
                  <i
                    data-tone="ready"
                    style={{
                      flex: String(ready),
                    }}
                  />
                )}
                {active > 0 && (
                  <i
                    data-tone="busy"
                    style={{
                      flex: String(active),
                    }}
                  />
                )}
                {failed > 0 && (
                  <i
                    data-tone="flag"
                    style={{
                      flex: String(failed),
                    }}
                  />
                )}
              </div>

              <div className="kb-filters">
                <div
                  className="kb-segments"
                  role="group"
                  aria-label={language.t("knowledge.workspace.library.statusFilter")}
                >
                  {(["all", "ready", "busy", "flag"] as const).map(
                    (status) =>
                      (status === "all" || countOf(status) > 0) && (
                        <button
                          type="button"
                          aria-pressed={ui.status === status}
                          data-filter={status}
                          data-tone={toneOf(status)}
                          onClick={() => ws.ui.setStore("status", status)}
                        >
                          {toneOf(status) && <span className="kb-dot" aria-hidden="true" />}
                          {statusLabel(status)} <span className="n">{countOf(status)}</span>
                        </button>
                      ),
                  )}
                </div>

                {folders.length > 0 && (
                  <select
                    className="kb-select"
                    aria-label={language.t("knowledge.workspace.library.folders")}
                    value={ui.folder}
                    onChange={(event) => ws.ui.setStore("folder", event.currentTarget.value)}
                  >
                    <option value="all">{language.t("knowledge.workspace.library.allFiles")}</option>
                    {folders.map((folder) => (
                      <option value={folder}>{folder}</option>
                    ))}
                  </select>
                )}

                <button
                  className="kb-sort"
                  type="button"
                  aria-label={language.t("knowledge.workspace.library.type")}
                  onClick={typeMenu}
                >
                  {ui.type === "all"
                    ? language.t("knowledge.workspace.library.type")
                    : language.t(typeLabelKey(ui.type))}
                  <Icon name="outline-chevron-down" className="ico ico-sm" />
                </button>

                <button
                  className="kb-sort"
                  type="button"
                  aria-label={language.t("knowledge.workspace.library.sort")}
                  onClick={sortMenu}
                >
                  {language.t(`knowledge.workspace.library.sort.${ui.sort}`)}
                  <Icon name="outline-chevron-down" className="ico ico-sm" />
                </button>
              </div>
            </div>
          )}

          {filtered.length > 0 ? (
            <div className="kb-files">
              {filtered.map((file) => (
                <div
                  className="kb-file"
                  data-selected={ui.selected.includes(file.path)}
                  onClick={(event) => openFile(event, file.path)}
                >
                  <button className="kb-file-main" type="button">
                    <span className="kb-file-name">{fileName(file)}</span>
                    <span className="kb-file-sub">
                      {language.t(typeLabelKey(fileType(file)))}
                      {`，${formatBytes(file.size)}，`}
                      {language.plural("knowledge.workspace.chunks", fileChunks(file), {
                        count: fileChunks(file),
                      })}
                    </span>
                  </button>
                  {fileStatus(file) === "failed" ? (
                    <button
                      className="kb-status"
                      type="button"
                      data-state="flag"
                      aria-label={language.t("knowledge.workspace.library.retry", {
                        name: fileName(file),
                      })}
                      onClick={(event) => {
                        event.stopPropagation()
                        void retry(file.path)
                      }}
                    >
                      <span className="kb-dot" aria-hidden="true" />
                      {language.t("knowledge.workspace.status.failed")}
                    </button>
                  ) : (
                    <FileStatus file={file} />
                  )}
                  <span className="kb-time">{formatWhen(fileUpdatedAt(file), language)}</span>
                  <button
                    className="kb-file-more"
                    type="button"
                    aria-label={language.t("knowledge.workspace.library.more")}
                    onClick={(event) => fileMenu(event, file.path)}
                  >
                    <Icon name="outline-dots" className="ico ico-sm" />
                  </button>
                </div>
              ))}
              <p className="kb-foot">
                {language.t("knowledge.workspace.library.foot.shown", {
                  shown: filtered.length,
                  total: own.length,
                })}
                {importing() && (() => {
                  const active = importing()!
                  return (
                    <span>
                      {` · ${language.t(`knowledge.import.stage.${active.stage}`)} ${active.processed}/${active.total}`}
                    </span>
                  )
                })()}
              </p>
            </div>
          ) : (
            (own.length > 0 || filtersActive()) && (
              <div className="kb-empty">
                <span className="kb-empty-glyph">
                  <Icon name={filtersActive() ? "magnifying-glass" : "folder-plus"} className="ico" />
                </span>
                <h2>
                  {language.t(
                    filtersActive()
                      ? "knowledge.workspace.library.filtered.title"
                      : "knowledge.workspace.library.empty.title",
                  )}
                </h2>
                <p>
                  {language.t(
                    filtersActive()
                      ? "knowledge.workspace.library.filtered.hint"
                      : "knowledge.workspace.library.empty.hint",
                  )}
                </p>
                {filtersActive() ? (
                  <button className="kb-neutral" type="button" onClick={() => ws.ui.clearFileFilters()}>
                    {language.t("knowledge.workspace.library.clearFilter")}
                  </button>
                ) : (
                  <button className="kb-primary" type="button" onClick={() => void upload()}>
                    <Icon name="outline-square-arrow" className="ico ico-sm" />
                    {language.t("knowledge.workspace.library.addFiles")}
                  </button>
                )}
              </div>
            )
          )}

          {own.length === 0 && !filtersActive() && (
            <div className="kb-empty">
              <span className="kb-empty-glyph">
                <Icon name="folder" className="ico" />
              </span>
              <h2>{language.t("knowledge.workspace.library.empty.title")}</h2>
              <p>{language.t("knowledge.workspace.library.empty.hint")}</p>
              <button className="kb-primary" type="button" onClick={() => void upload()}>
                <Icon name="outline-square-arrow" className="ico ico-sm" />
                {language.t("knowledge.workspace.library.addFiles")}
              </button>
            </div>
          )}
        </div>
      </div>

      {ui.selected.length > 0 && (
        <div className="kb-selbar" role="status">
          <span className="kb-sel-count">
            {language.t("knowledge.workspace.library.selected", {
              count: ui.selected.length,
            })}
          </span>
          <span className="kb-sel-sep" aria-hidden="true" />
          <button
            className="kb-neutral"
            type="button"
            onClick={() =>
              ws.ui.openDialog({
                type: "move",
                libraryID: opened.id,
                paths: [...ui.selected],
              })
            }
          >
            <Icon name="folder" className="ico ico-sm" />
            {language.t("knowledge.workspace.library.selection.move")}
          </button>
          <button className="kb-neutral" type="button" onClick={() => void exportFiles([...ui.selected])}>
            <Icon name="outline-square-arrow" className="ico ico-sm" />
            {language.t("knowledge.workspace.library.selection.export")}
          </button>
          <button
            className="kb-neutral"
            type="button"
            data-danger
            onClick={() =>
              ws.ui.openDialog({
                type: "confirm-delete",
                libraryID: opened.id,
                paths: [...ui.selected],
              })
            }
          >
            <Icon name="outline-trash" className="ico ico-sm" />
            {language.t("knowledge.workspace.library.selection.trash")}
          </button>
          <span className="kb-spacer" />
          <button
            className="kb-neutral"
            type="button"
            onClick={() =>
              ws.ui.selectPaths(
                filtered.map((file) => file.path),
                true,
              )
            }
          >
            {language.t("knowledge.files.select")}
          </button>
          <button className="kb-neutral" type="button" onClick={() => ws.ui.clearSelection()}>
            {language.t("knowledge.workspace.library.selection.clear")}
          </button>
        </div>
      )}
    </View>
  ) : (
    <div className="kb-scroll" />
  )
}
