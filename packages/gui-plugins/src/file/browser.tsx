import { type KeyboardEventHandler, useId, useMemo, useEffect, useRef, useState } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { produce } from "immer"
import { Accessor } from "@aicraft/ui/react"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Tooltip } from "@aicraft/ui/tooltip"
import { SessionFilePanelV2, SessionFilePanelV2Empty } from "@aicraft/session-ui/v2/session-file-panel-v2"
import { SessionReviewV2Sidebar, SessionReviewV2SidebarToggle } from "@aicraft/session-ui/v2/session-review-v2"
import { getFilename } from "@aicraft/util/path"
import { artifactKind } from "@aicraft/util/artifact"
import type { ChangeKind } from "@aicraft/aix/gui/review"
import {
  useKeyed,
  usePlugin,
  usePanel,
  type MountedSession,
  type PanelSidebar,
  type PanelTab,
  type SessionScreen,
} from "@aicraft/aix/gui"
import { current, useShared } from "./context"
import { fileTabPath, isFileTab } from "./path"
import { SessionFileView } from "./view"
/** @jsxImportSource react */
import SessionFileList, { applyFileListKeyDown } from "./list"
import PierreFileTree from "./pierre-tree"
const emptyFiles: string[] = []
export function SessionFileBrowserTab(props: {
  session: MountedSession
  screen: SessionScreen
  /** The file tab to show; absent while browsing. */
  id?: string
  placeholder: boolean
  active?: string
  kinds: ReadonlyMap<string, ChangeKind>
  state: PanelSidebar
  onSelect: (path: string) => void
  onSelectPermanent: (path: string) => void
  /** The "Open file" focus request this view's filter input should take, if any. */
  focusRequest: () => number | undefined
  mobile?: boolean
}) {
  const ctx = usePlugin()
  const shared = useShared()
  const file = props.screen.file
  const resultsID = `session-file-browser-results-${useId()}`
  const [store, setStore] = useState<{
    explicitHighlight?: string
    input?: HTMLInputElement
  }>(() => ({}))
  const filter = () => shared.filter.get(props.session.key)
  const setFilter = (value: string) => shared.filter.set(props.session.key, value)
  const setExplicitHighlight = (value: string) =>
    setStore((store) =>
      produce(store, (d) => {
        d.explicitHighlight = value
      }),
    )
  const sidebarOpened = () => props.placeholder || props.state.opened()
  const query = filter().trim()
  const [revealRequest, setRevealRequest] = useState(0)
  const filterInput = useRef<HTMLInputElement | null>(null)
  const search = useQuery({
    queryKey: [ctx.id, props.session.server.id, "session-open-file", file.root, query] as const,
    enabled: props.session.server.connected && query.length > 0,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      file.search(query, {
        limit: 200,
        signal,
      }),
    placeholderData: keepPreviousData,
  })
  const files = useMemo(() => {
    if (!query || search.isPending) return emptyFiles
    return [...new Set(search.data ?? emptyFiles)]
  }, [query, search.isPending, search.data])
  const highlighted = useMemo(() => {
    const values = files
    if (values.length === 0) return undefined
    const explicit = store.explicitHighlight
    if (explicit && values.includes(explicit)) return explicit
    return values[0]
  }, [files])
  const loading = useMemo(() => query.length > 0 && search.isPending, [query])
  const title = useMemo(() => {
    const project = props.session.listedProject ?? {
      worktree: file.root,
    }
    return project.name || getFilename(project.worktree) || project.worktree
  }, [])
  const optionID = (path: string) => `${resultsID}-option-${files.indexOf(path)}`

  // Moves keyboard focus to this view's own filter input once "Open file" asks this view for it and the input is
  // mounted; after the current render, so the input is in the document.
  useKeyed(
    () => {
      const input = store.input
      const request = props.focusRequest()
      return input && request !== undefined
        ? {
            input,
            request,
          }
        : undefined
    },
    (target) =>
      queueMicrotask(() => {
        if (target.input.isConnected) target.input.focus()
        shared.filter.focused(target.request)
      }),
    {
      equals: (previous, next) => previous.input === next.input && previous.request === next.request,
    },
  )
  const onFilterKeyDown: KeyboardEventHandler<HTMLInputElement> = (event) => {
    if (event.key === "Escape" && query) {
      event.preventDefault()
      setFilter("")
      return
    }
    if (!query) return
    applyFileListKeyDown(event.nativeEvent, files, highlighted, {
      onHighlight: setExplicitHighlight,
      onSelect: props.onSelectPermanent,
    })
  }

  // Keep the sidebar outside Kobalte Tabs.Content: a morphing content value
  // unmounts the whole panel on every file-tab switch and resets sidebar scroll.
  return (
    <SessionFilePanelV2
      toolbar={!props.mobile && !props.placeholder && !sidebarOpened()}
      toolbarStart={<span className="truncate font-[530]">{title}</span>}
      sidebarCollapsed={!sidebarOpened()}
      sidebarToggleGap={10}
      sidebarToggle={
        props.mobile ? undefined : (
          <SessionReviewV2SidebarToggle
            opened={sidebarOpened()}
            disabled={props.placeholder}
            onToggle={props.state.toggle}
          />
        )
      }
      sidebar={
        <SessionReviewV2Sidebar
          open={sidebarOpened()}
          transition={props.state.transition()}
          title={<span className="truncate font-[530]">{title}</span>}
          headerActions={
            props.mobile ? undefined : (
              <Tooltip value={<span>{ctx.t("tree.revealActive")}</span>}>
                <IconButton
                  variant="ghost"
                  size="small"
                  aria-label={ctx.t("tree.revealActive")}
                  disabled={!props.active}
                  onClick={() => {
                    // The tree is replaced by search results while filtering, so reveal acts on the tree itself.
                    setFilter("")
                    setRevealRequest((value) => value + 1)
                  }}
                  icon={<Icon name="locate" />}
                />
              </Tooltip>
            )
          }
          filter={filter()}
          onFilterChange={setFilter}
          onFilterKeyDown={onFilterKeyDown}
          filterRef={(element) => {
            filterInput.current = element
          }}
          filterControls={resultsID}
          filterActiveDescendant={highlighted ? optionID(highlighted!) : undefined}
          filterExpanded={query.length > 0 && files.length > 0}
          width={props.state.width()}
          onWidthChange={props.mobile ? undefined : props.state.resize}
        >
          {query ? (
            !loading ? (
              files.length > 0 ? (
                <SessionFileList
                  session={props.session}
                  screen={props.screen}
                  id={resultsID}
                  role="listbox"
                  optionID={optionID}
                  files={files}
                  kinds={props.kinds}
                  active={props.active}
                  highlighted={highlighted}
                  onFileClick={(path) => {
                    setExplicitHighlight(path)
                    props.onSelect(path)
                  }}
                  onFileDoubleClick={props.onSelectPermanent}
                />
              ) : (
                <div role="status" className="px-2 py-2 text-12-regular text-text-weak">
                  {ctx.t("palette.empty")}
                </div>
              )
            ) : (
              <div role="status" className="px-2 py-2 text-12-regular text-text-weak">
                {ctx.t("common.loading")}
                {ctx.t("common.loading.ellipsis")}
              </div>
            )
          ) : (
            <PierreFileTree
              session={props.session}
              screen={props.screen}
              active={props.active}
              revealRequest={() => revealRequest}
              kinds={props.kinds}
              draggable={!props.mobile}
              onFileClick={(node) => props.onSelect(node.path)}
              onFileDoubleClick={(node) => props.onSelectPermanent(node.path)}
            />
          )}
        </SessionReviewV2Sidebar>
      }
    >
      <SessionFileViews session={props.session} screen={props.screen} id={props.id} placeholder={props.placeholder} />
    </SessionFilePanelV2>
  )
}
function SessionFileViews(props: {
  session: MountedSession
  screen: SessionScreen
  id?: string
  placeholder: boolean
}) {
  const ctx = usePlugin()
  const panel = usePanel()
  const scope = useMemo(
    () => ({
      session: props.session.key,
      root: props.screen.file.root,
      screen: props.screen,
    }),
    [],
  )
  return (
    scope &&
    (() => {
      const offices = useMemo(
        () =>
          panel.open().filter((id) => {
            if (!isFileTab(id)) return false
            const kind = artifactKind(fileTabPath(scope.screen.file, id))
            return kind === "document" || kind === "spreadsheet" || kind === "presentation"
          }),
        [scope],
      )
      const selected = () => (props.placeholder ? undefined : props.id)
      const otherID = (() => {
        const id = selected()
        return id && !offices.includes(id) ? id : undefined
      })()
      return (
        <div className="relative min-h-0 flex-1">
          {props.placeholder && (
            <SessionFilePanelV2Empty>
              <div className="flex flex-col items-center gap-2 text-center text-text-weak">
                <Icon name="file-tree" size="large" className="mb-2" />
                <div className="text-[15px] font-medium leading-[13px] text-text-strong">{ctx.t("command.open")}</div>
                <div className="h-5 text-13-regular leading-5">{ctx.t("selectToOpen")}</div>
              </div>
            </SessionFilePanelV2Empty>
          )}
          {otherID && <SessionFileView session={props.session} screen={props.screen} id={otherID} />}
          {offices.map((id) => (
            <OfficeViewer key={id} id={id} session={props.session} screen={props.screen} active={selected() === id} />
          ))}
        </div>
      )
    })()
  )
}

/**
 * One open Office tab. A viewer stays mounted once the tab has been selected, so its worker and warm page canvases
 * survive switching away; closing the panel unmounts the whole set.
 */
function OfficeViewer(props: { id: string; session: MountedSession; screen: SessionScreen; active: boolean }) {
  const [visited, setVisited] = useState(props.active)
  if (props.active && !visited) setVisited(true)
  if (!visited) return null
  return (
    <div
      // Unlike display:none, this preserves the viewport geometry and its warm page canvases.
      className="absolute inset-0"
      style={{
        visibility: props.active ? "visible" : "hidden",
      }}
      inert={!props.active || undefined}
      aria-hidden={!props.active || undefined}
    >
      <SessionFileView session={props.session} screen={props.screen} id={props.id} />
    </div>
  )
}

/** The side panel render every file tab and the "Open file" launcher share. */
export default function FileBrowser(props: {
  tab: Accessor<PanelTab>
  session: MountedSession
  screen: SessionScreen
}) {
  const panel = usePanel()
  const shared = useShared()
  const id = () => props.tab().id
  const placeholder = () => !isFileTab(id())
  const empty = new Map<string, ChangeKind>()
  const changes = () => current(shared.changes())

  // Change markers in the tree load while a file tab or the file browser shows.
  useKeyed(
    () => (panel.visible() ? changes() : undefined),
    (service) =>
      useEffect(() => {
        return service.watch(props.screen, "files")
      }, []),
  )

  // Keep each file tab's last selection for the moment before a session's file view state loads. The handoff
  // outlives this view: the session's next view reads it.
  useKeyed(
    () => {
      const file = props.screen.file
      if (!file.ready()) return
      const files = Object.fromEntries(
        panel
          .open()
          .filter(isFileTab)
          .map((tab) => {
            const path = fileTabPath(file, tab)
            const selected = file.selection.get(path)
            return [path, selected && "start" in selected && "end" in selected ? selected : null] as const
          }),
      )
      return {
        session: props.session.key,
        files,
      }
    },
    (handoff) => shared.handoff.set(handoff.session, handoff.files),
  )
  return (
    <SessionFileBrowserTab
      session={props.session}
      screen={props.screen}
      id={placeholder() ? undefined : id()}
      placeholder={placeholder()}
      active={placeholder() ? undefined : fileTabPath(props.screen.file, id())}
      kinds={changes()?.kinds(props.session) ?? empty}
      state={panel.sidebar}
      onSelect={(path) =>
        shared.open(props.session, path, {
          tab: "preview",
        })
      }
      onSelectPermanent={(path) => shared.open(props.session, path)}
      focusRequest={() =>
        shared.filter.focusRequest({
          placement: "side",
          sessionKey: props.session.key,
          tabId: id(),
          visible: panel.visible(),
        })
      }
    />
  )
}
