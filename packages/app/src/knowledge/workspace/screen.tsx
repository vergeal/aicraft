import type * as React from "react";
/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import { useEffect, CSSProperties, ReactNode } from "react";
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { PagePanel } from "@/shell/page"
import { AgentsView } from "./agents"
import { useWorkspace } from "./context"
import { WorkspaceDialog } from "./dialogs"
import { DocView } from "./doc"
import { JobDrawer, JobsView } from "./jobs"
import { LibrariesView } from "./libraries"
import { LibraryView } from "./library"
import { SearchView } from "./search"
import "./workspace.css"
const MENU_WIDTH = 208
const MENU_MAX_HEIGHT = 260

/**
 * The knowledge destination: one reading column on the app's own canvas, the same measure as an
 * answer. The app's rail and titlebar stay outside this route; the page adds no navigation of its
 * own, only the header and the list the current view shows.
 */
export function WorkspaceScreen() {
  const ws = useWorkspace()
  // The navigation state is an external store; each rendered field is read
  // through a selector so a change repaints this view.
  const ui = {
    libraryID: ws.ui.useStore((state) => state.libraryID),
    docPath: ws.ui.useStore((state) => state.docPath),
  }
  const language = useLanguage()
  const platform = usePlatform()
  const currentLibraryID = () => {
    const id = ui.libraryID
    return id && ws.knowledge.libraries.get(id) ? id : undefined
  }
  // The layers are read through state, so the listener is rebound when one opens or closes: Escape has to
  // close the topmost one, and a stale closure would close the wrong layer.
  const { dialog, menu, drawer } = ws.ui
  const docPath = ui.docPath
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
        event.preventDefault()
        ws.ui.openSearch()
        return
      }
      if (event.key !== "Escape") return
      if (dialog) {
        ws.ui.closeDialog()
        return
      }
      if (menu) {
        ws.ui.closeMenu()
        return
      }
      if (docPath) {
        ws.ui.closeDoc()
        return
      }
      if (drawer) ws.ui.closeDrawer()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [dialog, menu, drawer, docPath])
  const pathsOf = (event: React.DragEvent) =>
    [...(event.dataTransfer?.files ?? [])].flatMap((file) => {
      const path = platform.getPathForFile?.(file)
      return path ? [path] : []
    })
  const hasFiles = (event: React.DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files")
  const drop = async (event: React.DragEvent) => {
    event.preventDefault()
    ws.ui.setDragging(false)
    const paths = pathsOf(event)
    if (!paths.length) return
    const id = currentLibraryID()
    if (!id) {
      ws.ui.notify(language.t("knowledge.workspace.drop.noLibrary"))
      return
    }
    const library = ws.knowledge.libraries.get(id)
    if (!library) return
    ws.knowledge.openLibrary(library)
    await ws.knowledge.runImport(paths)
  }
  return (
    <PagePanel>
      <div
        className="kbw"
        onDragOver={(event) => {
          if (!hasFiles(event)) return
          event.preventDefault()
          ws.ui.setDragging(true)
        }}
        onDragLeave={(event) => {
          if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
          ws.ui.setDragging(false)
        }}
        onDrop={(event) => void drop(event)}
      >
        <main className="work">
          <LibrariesView />
          <LibraryView />
          <DocView />
          <SearchView />
          <JobsView />
          <AgentsView />
          <WorkspaceDialog />
          <JobDrawer />
          <WorkspaceMenu />
          <WorkspaceToast />
          {ws.ui.dragging && (
            <div className="drop-overlay">
              <div className="drop-overlay-card">
                <Icon name="outline-arrow-up-right" className="ico" />
                <strong>{language.t("knowledge.workspace.drop.title")}</strong>
                <span>{language.t("knowledge.workspace.drop.hint")}</span>
              </div>
            </div>
          )}
        </main>
      </div>
    </PagePanel>
  )
}

/** Menus are placed by pointer position, then clamped so they never leave the window. */
function WorkspaceMenu() {
  const ws = useWorkspace()
  const menu = ws.ui.menu
  const style = (): CSSProperties => {
    if (!menu) return {}
    const left = Math.max(8, Math.min(menu.x, window.innerWidth - MENU_WIDTH - 8))
    const top = Math.max(8, Math.min(menu.y, window.innerHeight - MENU_MAX_HEIGHT))
    return {
      left: `${left}px`,
      top: `${top}px`,
    }
  }
  if (!menu) return null
  return (
      <MenuSurface style={style()}>
        {menu.items.map((item) =>
          "separator" in item ? (
            <div className="sep" aria-hidden="true" />
          ) : (
            <button
              type="button"
              role="menuitem"
              data-danger={item.danger ? "true" : undefined}
              onClick={() => {
                ws.ui.closeMenu()
                item.onSelect()
              }}
            >
              {item.icon && <Icon name={item.icon} className="ico" />}
              <span>{item.label}</span>
              {item.checked && (
                <span className="check">
                  <Icon name="check" className="ico ico-sm" />
                </span>
              )}
            </button>
          ),
        )}
      </MenuSurface>
  )
}
function MenuSurface(props: { style: CSSProperties; children: ReactNode }) {
  const ws = useWorkspace()
  useEffect(() => {
    const close = () => ws.ui.closeMenu()

    // The opening click already finished, so the next pointer down anywhere else dismisses the menu.
    window.addEventListener("pointerdown", close)
    return () => window.removeEventListener("pointerdown", close)
  }, [])
  return (
    <div className="menu" role="menu" style={props.style} onPointerDown={(event) => event.stopPropagation()}>
      {props.children}
    </div>
  )
}
function WorkspaceToast() {
  const ws = useWorkspace()
  const language = useLanguage()
  // Each new toast restarts its own lifetime; the previous timer is cleared with it.
  const toast = ws.ui.toast
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => ws.ui.dismissToast(), 4000)
    return () => clearTimeout(timer)
  }, [toast])
  if (!toast) return null
  return (
      <div className="toast" role="status">
        <Icon name="check" className="ico ico-sm" />
        <span>{toast.message}</span>
        {toast.actionLabel && (
          <button
            type="button"
            onClick={() => {
              toast.onAction?.()
              ws.ui.dismissToast()
            }}
          >
            {toast.actionLabel}
          </button>
        )}
        <button
          type="button"
          aria-label={language.t("knowledge.workspace.dialog.close")}
          onClick={() => ws.ui.dismissToast()}
        >
          <Icon name="close" className="ico ico-xs" />
        </button>
      </div>
  )
}
