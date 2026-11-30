/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import { KeyboardEvent, MouseEvent, useMemo } from "react"
import { useLanguage } from "@/runtime/i18n/language"
import type { KnowledgeFile } from "../store"
import { FileGlyph, LibraryGlyph, View } from "./bits"
import { useWorkspace } from "./context"
import {
  fileName,
  fileChunks,
  fileFolder,
  fileType,
  formatBytes,
  formatWhen,
  libraryUpdatedAt,
  typeLabelKey,
} from "./format"
import type { LibraryCollection, MenuItem } from "./state"
const RECENT_LIMIT = 5

/**
 * The knowledge index, as drawn in docs/standard/design/prototypes/knowledge-index.html:
 * one column, a right-aligned page-number column, and a hairline under each chapter title.
 */
export function LibrariesView() {
  const ws = useWorkspace()
  // The navigation state is an external store; each rendered field is read
  // through a selector so a change repaints this view.
  const ui = {
    libraryQuery: ws.ui.useStore((state) => state.libraryQuery),
    librarySort: ws.ui.useStore((state) => state.librarySort),
    collection: ws.ui.useStore((state) => state.collection),
  }
  const language = useLanguage()
  const libraries = () => ws.knowledge.libraries.libraries()
  const query = () => ui.libraryQuery.trim().toLocaleLowerCase()
  const rows = useMemo(() => {
    const needle = query()
    const list = libraries().filter(
      (library) =>
        !needle ||
        `${library.name}\n${library.summary ?? ""}\n${library.description ?? ""}`.toLocaleLowerCase().includes(needle),
    )
    if (ui.librarySort === "name") {
      return [...list].sort((left, right) => left.name.localeCompare(right.name, "zh-Hans-CN"))
    }
    if (ui.librarySort === "count") {
      return [...list].sort((left, right) => right.files.length - left.files.length)
    }
    return [...list].sort((left, right) => libraryUpdatedAt(right) - libraryUpdatedAt(left))
  }, [])
  const favorites = useMemo(() => libraries().filter((library) => library.favorite), [])
  const favoriteDocuments = useMemo(() => ws.documents.filter((entry) => entry.file.favorite), [])
  const trash = useMemo(
    () =>
      libraries()
        .map((library) => ({
          library,
          files: library.files.filter((file) => file.deletedAt),
        }))
        .filter((group) => group.files.length > 0),
    [],
  )
  const trashCount = useMemo(() => trash.reduce((total, group) => total + group.files.length, 0), [trash])
  const recent = useMemo(() => {
    const needle = query()
    return [...ws.documents]
      .filter((entry) => entry.file.openedAt)
      .filter(
        (entry) => !needle || `${fileName(entry.file)}\n${entry.library.name}`.toLocaleLowerCase().includes(needle),
      )
      .sort((left, right) => (right.file.openedAt ?? 0) - (left.file.openedAt ?? 0))
      .slice(0, RECENT_LIMIT)
  }, [])
  const pending = useMemo(
    () => ws.documents.filter((entry) => (entry.file.processing?.status ?? "ready") !== "ready").length,
    [],
  )
  const collectionTabs = useMemo(
    (): ReadonlyArray<{
      id: LibraryCollection
      label: string
      count: number
    }> => [
      {
        id: "libraries",
        label: language.t("knowledge.workspace.collections.all"),
        count: rows.length,
      },
      {
        id: "favorites",
        label: language.t("knowledge.workspace.collections.favorites"),
        count: favorites.length + favoriteDocuments.length,
      },
      {
        id: "trash",
        label: language.t("knowledge.workspace.collections.trash"),
        count: trashCount,
      },
    ],
    [rows, favorites, favoriteDocuments, trashCount],
  )
  const live = (files: ReadonlyArray<KnowledgeFile>) => files.filter((file) => !file.deletedAt)
  const chunks = (files: ReadonlyArray<KnowledgeFile>) =>
    live(files).reduce((total, file) => total + fileChunks(file), 0)
  const summaryOf = (library: { summary?: string; description?: string }) =>
    library.summary || library.description || language.t("knowledge.summary.empty")
  const openRow = (event: KeyboardEvent, run: () => void) => {
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    run()
  }
  const libraryMenu = (event: MouseEvent, libraryID: string) => {
    event.preventDefault()
    const library = ws.knowledge.libraries.get(libraryID)
    if (!library) return
    if (!(event.currentTarget instanceof HTMLElement)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const items: MenuItem[] = [
      {
        label: language.t("knowledge.workspace.menu.open"),
        icon: "library",
        onSelect: () => ws.openLibrary(libraryID),
      },
      {
        label: language.t("knowledge.workspace.menu.rename"),
        icon: "edit",
        onSelect: () =>
          ws.ui.openDialog({
            type: "rename-library",
            libraryID,
          }),
      },
      {
        label: language.t(
          library.favorite ? "knowledge.workspace.menu.unfavorite" : "knowledge.workspace.menu.favorite",
        ),
        icon: "pin",
        onSelect: () => {
          ws.knowledge.libraries.setFavorite(libraryID, !library.favorite)
          ws.ui.notify(
            language.t(
              library.favorite ? "knowledge.workspace.toast.unfavorite" : "knowledge.workspace.toast.favorite",
              {
                name: library.name,
              },
            ),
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
            libraryID,
          }),
      },
    ]
    ws.ui.openMenu({
      x: rect.right,
      y: rect.bottom + 4,
      items,
    })
  }
  const documentMenu = (event: MouseEvent, libraryID: string, path: string) => {
    event.preventDefault()
    const library = ws.knowledge.libraries.get(libraryID)
    const file = library?.files.find((entry) => entry.path === path)
    if (!library || !file) return
    if (!(event.currentTarget instanceof HTMLElement)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const items: MenuItem[] = [
      {
        label: language.t("knowledge.workspace.menu.open"),
        icon: "file-document",
        onSelect: () => ws.openDocument(libraryID, path),
      },
      {
        label: language.t("knowledge.workspace.menu.unfavorite"),
        icon: "pin",
        onSelect: () => ws.knowledge.libraries.setFileFavorite(libraryID, path, false),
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
            libraryID,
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
  const restore = (libraryID: string, path: string) => {
    ws.knowledge.libraries.restoreFiles(libraryID, [path])
    ws.ui.notify(language.t("knowledge.workspace.toast.restored"))
  }
  const libraryRow = (library: ReturnType<typeof libraries>[number]) => (
    <div
      className="kb-row"
      role="button"
      tabIndex={0}
      onClick={() => ws.openLibrary(library.id)}
      onKeyDown={(event) => openRow(event, () => ws.openLibrary(library.id))}
      onContextMenu={(event) => libraryMenu(event, library.id)}
    >
      <span className="kb-tile">
        <LibraryGlyph />
      </span>
      <span className="kb-copy">
        <span className="kb-name">{library.name}</span>
        <span className="kb-desc">{summaryOf(library)}</span>
      </span>
      <span className="kb-index">
        <span>{live(library.files).length}</span>
        <span>{chunks(library.files)}</span>
      </span>
      <Icon name="outline-chevron-right" className="ico kb-go" />
    </div>
  )
  return (
    <View name="libraries">
      <div className="kb-scroll" data-scrollable>
        <div className="kb-page">
          <header className="kb-head">
            <div>
              <h1>{language.t("knowledge.workspace.title")}</h1>
              <p>{language.t("knowledge.workspace.libraries.description")}</p>
            </div>
            <div className="kb-tools">
              <label className="kb-search">
                <Icon name="magnifying-glass" className="ico ico-sm" />
                <input
                  type="search"
                  placeholder={language.t("knowledge.workspace.libraries.search")}
                  aria-label={language.t("knowledge.workspace.libraries.search")}
                  autoComplete="off"
                  value={ui.libraryQuery}
                  onInput={(event) => ws.ui.setStore("libraryQuery", event.currentTarget.value)}
                />
              </label>
              <button
                className="kb-icon-btn"
                type="button"
                aria-label={language.t("knowledge.workspace.nav.jobs")}
                onClick={() => ws.ui.go("jobs")}
              >
                <Icon name="outline-list-changelog" className="ico" />
                {pending > 0 && <span className="kb-badge">{pending}</span>}
              </button>
              <button
                className="kb-icon-btn"
                type="button"
                aria-label={language.t("knowledge.workspace.nav.agents")}
                onClick={() => ws.ui.go("agents")}
              >
                <Icon name="outline-brain" className="ico" />
              </button>
              <button
                className="kb-primary"
                type="button"
                onClick={() =>
                  ws.ui.openDialog({
                    type: "new-library",
                  })
                }
              >
                <Icon name="plus" className="ico ico-sm" />
                {language.t("knowledge.new")}
              </button>
            </div>
          </header>

          <div className="kb-tabs" role="tablist" aria-label={language.t("knowledge.workspace.nav.label")}>
            {collectionTabs.map((tab) => (
              <button
                type="button"
                role="tab"
                aria-selected={ui.collection === tab.id}
                onClick={() => ws.ui.setStore("collection", tab.id)}
              >
                {tab.label} <span className="n">{tab.count}</span>
              </button>
            ))}
          </div>

          {ui.collection === "libraries" &&
            (rows.length > 0 || recent.length > 0 ? (
              <>
                {rows.length > 0 && (
                  <section className="kb-group">
                    <div className="kb-group-head">
                      <h2>{language.t("knowledge.workspace.collections.libraries")}</h2>
                      <span className="kb-rule" aria-hidden="true" />
                      <span className="kb-cols" aria-hidden="true">
                        <span>{language.t("knowledge.workspace.libraries.columns.documents")}</span>
                        <span>{language.t("knowledge.workspace.libraries.columns.chunks")}</span>
                      </span>
                    </div>
                    <div className="kb-rows">{rows.map((library) => libraryRow(library))}</div>
                  </section>
                )}
                {recent.length > 0 && (
                  <section className="kb-group">
                    <div className="kb-group-head">
                      <h2>{language.t("knowledge.workspace.collections.recent")}</h2>
                      <span className="kb-rule" aria-hidden="true" />
                    </div>
                    <div className="kb-rows">
                      {recent.map((entry) => (
                        <div
                          className="kb-row"
                          data-kind="recent"
                          role="button"
                          tabIndex={0}
                          onClick={() => ws.openDocument(entry.library.id, entry.file.path)}
                          onKeyDown={(event) =>
                            openRow(event, () => ws.openDocument(entry.library.id, entry.file.path))
                          }
                        >
                          <span className="kb-tile">
                            <FileGlyph />
                          </span>
                          <span className="kb-copy">
                            <span className="kb-name">{fileName(entry.file)}</span>
                            <span className="kb-desc">
                              {entry.library.name}
                              {fileFolder(entry.file) && ` › ${fileFolder(entry.file)}`}
                            </span>
                          </span>
                          <span className="kb-when">{formatWhen(entry.file.openedAt, language)}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {rows.length > 0 && (
                  <p className="kb-foot">
                    {language.t("knowledge.workspace.libraries.foot", {
                      libraries: rows.length,
                      documents: libraries().reduce((total, library) => total + live(library.files).length, 0),
                      chunks: libraries().reduce((total, library) => total + chunks(library.files), 0),
                    })}
                  </p>
                )}
              </>
            ) : (
              <div className="kb-empty">
                <span className="kb-empty-glyph">
                  <Icon name="library" className="ico" />
                </span>
                <h2>
                  {query()
                    ? language.t("knowledge.search.empty")
                    : language.t("knowledge.workspace.libraries.empty.title")}
                </h2>
                <p>
                  {query()
                    ? language.t("knowledge.workspace.library.filtered.hint")
                    : language.t("knowledge.workspace.libraries.empty.hint")}
                </p>
                {!query() && (
                  <button
                    className="kb-primary"
                    type="button"
                    onClick={() =>
                      ws.ui.openDialog({
                        type: "new-library",
                      })
                    }
                  >
                    <Icon name="plus" className="ico ico-sm" />
                    {language.t("knowledge.new")}
                  </button>
                )}
              </div>
            ))}

          {ui.collection === "favorites" &&
            (favorites.length > 0 || favoriteDocuments.length > 0 ? (
              <>
                {favorites.length > 0 && (
                  <section className="kb-group">
                    <div className="kb-group-head">
                      <h2>{language.t("knowledge.workspace.collections.favoriteLibraries")}</h2>
                      <span className="kb-rule" aria-hidden="true" />
                      <span className="kb-cols" aria-hidden="true">
                        <span>{language.t("knowledge.workspace.libraries.columns.documents")}</span>
                        <span>{language.t("knowledge.workspace.libraries.columns.chunks")}</span>
                      </span>
                    </div>
                    <div className="kb-rows">{favorites.map((library) => libraryRow(library))}</div>
                  </section>
                )}
                {favoriteDocuments.length > 0 && (
                  <section className="kb-group">
                    <div className="kb-group-head">
                      <h2>{language.t("knowledge.workspace.collections.favoriteDocuments")}</h2>
                      <span className="kb-rule" aria-hidden="true" />
                    </div>
                    <div className="kb-rows">
                      {favoriteDocuments.map((entry) => (
                        <div
                          className="kb-row"
                          data-kind="recent"
                          role="button"
                          tabIndex={0}
                          onClick={() => ws.openDocument(entry.library.id, entry.file.path)}
                          onKeyDown={(event) =>
                            openRow(event, () => ws.openDocument(entry.library.id, entry.file.path))
                          }
                          onContextMenu={(event) => documentMenu(event, entry.library.id, entry.file.path)}
                        >
                          <span className="kb-tile">
                            <FileGlyph />
                          </span>
                          <span className="kb-copy">
                            <span className="kb-name">{fileName(entry.file)}</span>
                            <span className="kb-desc">
                              {entry.library.name}
                              {` › ${language.t(typeLabelKey(fileType(entry.file)))}`}
                            </span>
                          </span>
                          <span
                            className="kb-row-flag"
                            aria-label={language.t("knowledge.workspace.collections.favorite")}
                          >
                            <Icon name="pin" className="ico ico-sm" />
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            ) : (
              <div className="kb-empty">
                <span className="kb-empty-glyph">
                  <Icon name="pin" className="ico" />
                </span>
                <h2>{language.t("knowledge.workspace.collections.favoritesEmpty.title")}</h2>
                <p>{language.t("knowledge.workspace.collections.favoritesEmpty.hint")}</p>
              </div>
            ))}

          {ui.collection === "trash" &&
            (trash.length > 0 ? (
              <>
                {trash.map((group) => (
                  <section className="kb-group">
                    <div className="kb-group-head">
                      <h2>{group.library.name}</h2>
                      <span className="kb-rule" aria-hidden="true" />
                      <span className="kb-cols" aria-hidden="true">
                        <span>{language.t("knowledge.workspace.library.columns.size")}</span>
                        <span />
                      </span>
                    </div>
                    <div className="kb-rows">
                      {group.files.map((file) => (
                        <div className="kb-row" data-kind="trash">
                          <span className="kb-tile">
                            <FileGlyph />
                          </span>
                          <span className="kb-copy">
                            <span className="kb-name">{fileName(file)}</span>
                            <span className="kb-desc">
                              {language.t("knowledge.workspace.collections.deletedAt", {
                                time: formatWhen(file.deletedAt, language),
                              })}
                            </span>
                          </span>
                          <span className="kb-index">
                            <span>{formatBytes(file.size)}</span>
                          </span>
                          <span className="kb-row-actions">
                            <button
                              className="kb-row-link"
                              type="button"
                              onClick={() => restore(group.library.id, file.path)}
                            >
                              {language.t("knowledge.workspace.collections.restore")}
                            </button>
                            <button
                              className="kb-row-link"
                              type="button"
                              data-danger
                              onClick={() =>
                                ws.ui.openDialog({
                                  type: "confirm-purge",
                                  libraryID: group.library.id,
                                  path: file.path,
                                })
                              }
                            >
                              {language.t("knowledge.workspace.collections.purge")}
                            </button>
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
                <p className="kb-foot">{language.t("knowledge.workspace.collections.trashNote")}</p>
                <button
                  className="kb-neutral"
                  type="button"
                  onClick={() =>
                    ws.ui.openDialog({
                      type: "confirm-empty-trash",
                    })
                  }
                >
                  {language.t("knowledge.workspace.collections.emptyTrash")}
                </button>
              </>
            ) : (
              <div className="kb-empty">
                <span className="kb-empty-glyph">
                  <Icon name="trash" className="ico" />
                </span>
                <h2>{language.t("knowledge.workspace.collections.trashEmpty.title")}</h2>
                <p>{language.t("knowledge.workspace.collections.trashEmpty.hint")}</p>
              </div>
            ))}
        </div>
      </div>
    </View>
  )
}
