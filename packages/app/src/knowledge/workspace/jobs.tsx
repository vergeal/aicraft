/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { useEffect, useRef } from "react"
import { useLanguage } from "@/runtime/i18n/language"
import { FileGlyph, FileStatus, trapModalTab, View } from "./bits"
import { useWorkspace } from "./context"
import {
  fileName,
  fileChunks,
  fileFolder,
  fileProgress,
  fileStatus,
  fileType,
  fileUpdatedAt,
  formatBytes,
  formatWhen,
  typeLabelKey,
} from "./format"
import type { KnowledgeFileStatus } from "../store"
import type { JobTab } from "./state"
const ACTIVE_STATUSES: ReadonlyArray<KnowledgeFileStatus> = ["pending", "parsing", "indexing"]
const stageLabelKey = (status: ReturnType<typeof fileStatus>) => `knowledge.workspace.jobs.stage.${status}` as const
const EMPTY_KEYS = {
  active: "knowledge.workspace.jobs.empty.active",
  failed: "knowledge.workspace.jobs.empty.failed",
  done: "knowledge.workspace.jobs.empty.done",
} as const
const STAGE_ICONS = {
  done: "check",
  failed: "outline-hexagonal-warning",
  active: "refresh",
  pending: "refresh",
} as const
type DrawerStage = "parse" | "convert" | "chunk" | "embed" | "done"
type DrawerStageRow = {
  key: DrawerStage
  state: "done" | "active" | "pending" | "failed"
  detail: string
}

/** Advanced surface: every parse and index job, its progress, and why one failed. */
export function JobsView() {
  const ws = useWorkspace()
  // The navigation state is an external store; each rendered field is read
  // through a selector so a change repaints this view.
  const ui = {
    jobTab: ws.ui.useStore((state) => state.jobTab),
  }
  const language = useLanguage()
  // Derived every render: the documents and their processing status arrive after the first render, and empty
  // dependency lists kept every job list empty.
  const active = ws.documents.filter((entry) => ACTIVE_STATUSES.includes(fileStatus(entry.file)))
  const failed = ws.documents.filter((entry) => fileStatus(entry.file) === "failed")
  const done = ws.documents.filter((entry) => fileStatus(entry.file) === "ready")
  const rows = (() => {
    if (ui.jobTab === "failed") return failed
    if (ui.jobTab === "done") return done
    return active
  })()
  const tabs: ReadonlyArray<{
    id: JobTab
    label: string
    count: number
  }> = [
    {
      id: "active",
      label: language.t("knowledge.workspace.jobs.tab.active"),
      count: active.length,
    },
    {
      id: "failed",
      label: language.t("knowledge.workspace.jobs.tab.failed"),
      count: failed.length,
    },
    {
      id: "done",
      label: language.t("knowledge.workspace.jobs.tab.done"),
      count: done.length,
    },
  ]
  const retry = async (libraryID: string, path: string) => {
    const library = ws.knowledge.libraries.get(libraryID)
    const file = library?.files.find((entry) => entry.path === path)
    if (!library || !file) return
    ws.knowledge.libraries.patchFile(libraryID, path, {
      processing: {
        status: "pending",
        progress: 0,
        at: Date.now(),
      },
    })
    ws.knowledge.openLibrary(library)
    await ws.knowledge.runImport([file.source || file.path])
  }
  const retryAll = async () => {
    for (const entry of failed) {
      await retry(entry.library.id, entry.file.path)
    }
    ws.ui.notify(
      language.t("knowledge.workspace.jobs.retried", {
        count: failed.length,
      }),
    )
  }
  return (
    <View name="jobs">
      <div className="kb-scroll" data-scrollable>
        <div className="kb-page">
          <button className="kb-back" type="button" onClick={() => ws.ui.go("libraries")}>
            <Icon name="outline-arrow-left" className="ico ico-sm" />
            {language.t("knowledge.workspace.title")}
          </button>

          <header className="kb-head">
            <div>
              <h1>{language.t("knowledge.workspace.jobs.title")}</h1>
              <p>{language.t("knowledge.workspace.jobs.description")}</p>
            </div>
            <div className="kb-tools">
              <button
                className="kb-neutral"
                type="button"
                disabled={failed.length === 0}
                onClick={() => void retryAll()}
              >
                <Icon name="refresh" className="ico ico-sm" />
                {language.t("knowledge.workspace.jobs.retryAll")}
              </button>
            </div>
          </header>

          <p className="kb-meta">
            <span>
              {language.t("knowledge.workspace.jobs.summary.running", {
                count: active.length,
              })}
            </span>
            <span>
              {language.t("knowledge.workspace.jobs.summary.failed", {
                count: failed.length,
              })}
            </span>
            <span>
              {language.t("knowledge.workspace.jobs.summary.done", {
                count: done.length,
              })}
            </span>
            <span>{language.t("knowledge.workspace.jobs.summary.local")}</span>
          </p>

          <div className="kb-toolbar">
            <div className="kb-segments" role="tablist" aria-label={language.t("knowledge.workspace.jobs.tabs")}>
              {tabs.map((tab) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={ui.jobTab === tab.id}
                  onClick={() => ws.ui.setStore("jobTab", tab.id)}
                >
                  {tab.label}
                  <span className="kb-count">{tab.count}</span>
                </button>
              ))}
            </div>
          </div>

          {rows.length > 0 ? (
            <div className="kb-item-rows" role="list">
              {rows.map((entry) => {
                const status = () => fileStatus(entry.file)
                const percent = () => (status() === "ready" ? 100 : fileProgress(entry.file))
                return (
                  <div
                    className="kb-job"
                    role="listitem"
                    tabIndex={0}
                    onClick={() => ws.ui.openDrawer(entry.library.id, entry.file.path)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") ws.ui.openDrawer(entry.library.id, entry.file.path)
                    }}
                  >
                    <span className="kb-item-glyph">
                      <FileGlyph />
                    </span>
                    <span className="kb-item-body">
                      <span className="kb-item-title">{fileName(entry.file)}</span>
                      <span className="kb-item-sub">
                        {status() === "failed" ? (
                          <span className="kb-error">{entry.file.processing?.error}</span>
                        ) : (
                          <>
                            {language.t(typeLabelKey(fileType(entry.file)))}
                            <span className="kb-sep" aria-hidden="true" />
                            {formatBytes(entry.file.size)}
                          </>
                        )}
                        <span className="kb-sep" aria-hidden="true" />
                        {entry.library.name}
                      </span>
                    </span>
                    <span className="kb-job-progress">
                      <span className="kb-track">
                        <span
                          className="kb-fill"
                          data-state={status() === "failed" ? "failed" : undefined}
                          style={{
                            width: `${percent()}%`,
                          }}
                        />
                      </span>
                      <span className="kb-pct">{status() === "failed" ? "—" : `${percent()}%`}</span>
                    </span>
                    <span className="kb-job-status">
                      <FileStatus file={entry.file} />
                    </span>
                    <span className="kb-job-action">
                      {status() === "failed" ? (
                        <button
                          className="kb-row-link"
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            void retry(entry.library.id, entry.file.path)
                          }}
                        >
                          {language.t("knowledge.workspace.library.retry.short")}
                        </button>
                      ) : (
                        <span className="kb-time">{formatWhen(fileUpdatedAt(entry.file), language)}</span>
                      )}
                    </span>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="kb-empty">
              <span className="kb-empty-glyph">
                <Icon name="check" className="ico" />
              </span>
              <h2>{language.t(EMPTY_KEYS[ui.jobTab])}</h2>
              <p>{language.t("knowledge.workspace.jobs.empty.hint")}</p>
            </div>
          )}
        </div>
      </div>
    </View>
  )
}

/** The processing detail the summary row leaves out: stages, slice count and the failure reason. */
export function JobDrawer() {
  const ws = useWorkspace()
  const language = useLanguage()
  const panel = useRef<HTMLElement | undefined>(undefined)
  const opener = useRef<HTMLElement | undefined>(undefined)
  const drawer = ws.ui.drawer
  // Keyed on the drawer: mounted with no drawer open it never saw one, so the panel was never focused and the
  // opener was never given focus back.
  useEffect(() => {
    if (drawer) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
      queueMicrotask(() => panel.current?.focus())
      return
    }
    opener.current?.focus()
    opener.current = undefined
  }, [drawer])
  const entry = () => {
    if (!drawer) return undefined
    const library = ws.knowledge.libraries.get(drawer.libraryID)
    const file = library?.files.find((candidate) => candidate.path === drawer.path)
    return library && file
      ? {
          library,
          file,
        }
      : undefined
  }
  const retry = () => {
    const current = entry()
    if (!current) return
    ws.knowledge.libraries.patchFile(current.library.id, current.file.path, {
      processing: {
        status: "pending",
        progress: 0,
        at: Date.now(),
      },
    })
    ws.knowledge.openLibrary(current.library)
    void ws.knowledge.runImport([current.file.source || current.file.path])
    ws.ui.closeDrawer()
  }
  // Computed every render from the open drawer's file: an empty dependency list froze the stages of the first
  // render, when no drawer was open.
  const stages: ReadonlyArray<DrawerStageRow> = (() => {
    const file = entry()?.file
    if (!file) return []
    const status = fileStatus(file)
    if (status === "ready")
      return [
        {
          key: "done",
          state: "done",
          detail: "",
        },
      ]
    if (status === "failed") {
      return [
        {
          key: "parse",
          state: "done",
          detail: "",
        },
        {
          key: "convert",
          state: "done",
          detail: "",
        },
        {
          key: "chunk",
          state: "done",
          detail: "",
        },
        {
          key: "embed",
          state: "failed",
          detail: file.processing?.error ?? "",
        },
      ]
    }
    if (status === "parsing") {
      return [
        {
          key: "parse",
          state: "active",
          detail: `${fileProgress(file)}%`,
        },
        {
          key: "convert",
          state: "pending",
          detail: "",
        },
        {
          key: "chunk",
          state: "pending",
          detail: "",
        },
        {
          key: "embed",
          state: "pending",
          detail: "",
        },
      ]
    }
    if (status === "indexing") {
      return [
        {
          key: "parse",
          state: "done",
          detail: "",
        },
        {
          key: "convert",
          state: "done",
          detail: "",
        },
        {
          key: "chunk",
          state: "done",
          detail: "",
        },
        {
          key: "embed",
          state: "active",
          detail: `${fileProgress(file)}%`,
        },
      ]
    }
    return [
      {
        key: "parse",
        state: "pending",
        detail: "",
      },
      {
        key: "convert",
        state: "pending",
        detail: "",
      },
      {
        key: "chunk",
        state: "pending",
        detail: "",
      },
      {
        key: "embed",
        state: "pending",
        detail: "",
      },
    ]
  })()
  const opened = entry()
  if (!opened) return null
  return (
      <>
        <div className="drawer-scrim" onClick={() => ws.ui.closeDrawer()} />
        <aside
          className="drawer"
          role="dialog"
          aria-modal="true"
          aria-label={language.t("knowledge.workspace.jobs.drawer.title")}
          tabIndex={-1}
          ref={(el) => { panel.current = el ?? undefined }}
          onKeyDown={(event) => trapModalTab(event, panel.current)}
        >
          <div className="drawer-head">
            <h2>{language.t("knowledge.workspace.jobs.drawer.title")}</h2>
            <button
              className="icon-btn"
              type="button"
              aria-label={language.t("knowledge.workspace.dialog.close")}
              onClick={() => ws.ui.closeDrawer()}
            >
              <Icon name="close" className="ico ico-sm" />
            </button>
          </div>

          <div className="drawer-body" data-scrollable>
            <div className="drawer-status">
              <FileStatus file={opened.file} />
              <span className="drawer-task">{opened.file.path}</span>
            </div>

            <div className="drawer-doc">
              <FileGlyph />
              <div>
                <div className="name">{fileName(opened.file)}</div>
                <div className="lib">
                  {opened.library.name} · {fileFolder(opened.file) || "—"} · {formatBytes(opened.file.size)}
                </div>
              </div>
            </div>

            {opened.file.processing?.error && (
              <div className="agent-note" data-tone="danger">
                <Icon name="outline-hexagonal-warning" className="ico" />
                <span>{opened.file.processing?.error}</span>
              </div>
            )}

            <div className="drawer-section">
              <h3>{language.t("knowledge.workspace.jobs.drawer.stages")}</h3>
              <div className="stage-list">
                {stages.map((stage) => (
                  <div className="stage" data-state={stage.state}>
                    <span className="stage-icon">
                      {stage.state !== "pending" ? (
                        stage.state === "active" ? (
                          <Loader className="size-3.5" />
                        ) : (
                          <Icon name={STAGE_ICONS[stage.state]} className="ico ico-xs" />
                        )
                      ) : (
                        <span className="ring" aria-hidden="true" />
                      )}
                    </span>
                    <span className="stage-copy">
                      <strong>{language.t(`knowledge.workspace.jobs.drawer.stage.${stage.key}` as const)}</strong>
                      {stage.detail && <span className={stage.state === "failed" ? "reason" : ""}>{stage.detail}</span>}
                    </span>
                  </div>
                ))}
              </div>
              <div className="drawer-progress">
                <i
                  data-state={fileStatus(opened.file) === "failed" ? "failed" : undefined}
                  style={{
                    width: `${fileStatus(opened.file) === "ready" ? 100 : fileProgress(opened.file)}%`,
                  }}
                />
              </div>
            </div>

            <div className="drawer-section">
              <h3>{language.t("knowledge.workspace.jobs.drawer.index")}</h3>
              <dl className="drawer-meta">
                <dt>{language.t("knowledge.workspace.jobs.drawer.source")}</dt>
                <dd>{opened.file.path}</dd>
                <dt>{language.t("knowledge.workspace.jobs.drawer.chunks")}</dt>
                <dd>{fileChunks(opened.file)}</dd>
                <dt>{language.t("knowledge.workspace.jobs.drawer.embedding")}</dt>
                <dd>{language.t(stageLabelKey(fileStatus(opened.file)))}</dd>
                <dt>{language.t("knowledge.workspace.jobs.drawer.updated")}</dt>
                <dd>{formatWhen(fileUpdatedAt(opened.file), language)}</dd>
              </dl>
              <p className="drawer-note">{language.t("knowledge.workspace.jobs.drawer.note")}</p>
            </div>
          </div>

          <div className="drawer-foot">
            {fileStatus(opened.file) === "failed" ? (
              <button className="btn btn-ghost" type="button" onClick={retry}>
                <Icon name="refresh" className="ico" />
                {language.t("knowledge.workspace.jobs.drawer.retry")}
              </button>
            ) : (
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => {
                  ws.ui.closeDrawer()
                  ws.openDocument(opened.library.id, opened.file.path)
                }}
              >
                <Icon name="file-document" className="ico" />
                {language.t("knowledge.workspace.jobs.drawer.open")}
              </button>
            )}
            <span className="spacer" />
            <button className="btn" type="button" onClick={() => ws.ui.closeDrawer()}>
              {language.t("knowledge.workspace.dialog.close")}
            </button>
          </div>
        </aside>
      </>
  )
}
