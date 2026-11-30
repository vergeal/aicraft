/** @jsxImportSource react */
import { type JSX, type KeyboardEventHandler, useMemo, createElement, useState } from "react"
import type { FileDiffInfo } from "@aicraft/client/promise"
import {
  SESSION_REVIEW_V2_SIDEBAR_WIDTH_MAX,
  SESSION_REVIEW_V2_SIDEBAR_WIDTH_MIN,
  SessionReviewV2,
  SessionReviewV2Sidebar,
  SessionReviewV2SidebarToggle,
  type SessionReviewExpandMode,
} from "@aicraft/session-ui/v2/session-review-v2"
import { SessionReviewFilePreviewV2 } from "@aicraft/session-ui/v2/session-review-file-preview-v2"
import { DiffChanges } from "@aicraft/ui/diff-changes"
import type {
  SessionReviewComment,
  SessionReviewCommentActions,
  SessionReviewCommentDelete,
  SessionReviewCommentUpdate,
  SessionReviewDiffStyle,
  SessionReviewFocus,
  SessionReviewLineComment,
} from "@aicraft/session-ui/session-review"
import { useResource } from "@aicraft/ui/use-resource"
import { usePlugin, usePanel, type MountedSession, type PanelSidebar, type SessionScreen } from "@aicraft/aix/gui"
import { FileTree, OpenInApp } from "@aicraft/aix/gui/file"
import {
  applyFileListKeyDown,
  filterReviewFiles,
  isReviewFolder,
  reviewDiffKinds,
  reviewDiffNeedsLoad,
  sortReviewPaths,
  type RenderDiff,
} from "./kinds"
import type { ReviewDiffView } from "./machine"
import type { ReviewModel } from "./model"
import { ReviewPanelEmpty, ReviewTitle } from "./parts"
import type Review from "./index"
type ReviewPanelState = {
  sidebar: PanelSidebar
  filter: () => string
  setFilter: (value: string) => void
  expandMode: () => SessionReviewExpandMode
  setExpandMode: (mode: SessionReviewExpandMode) => void
}
type ReviewPanelProps = {
  session: MountedSession
  /** The session screen, whose workspace the panel reads files from. */
  screen: SessionScreen
  title?: JSX.Element
  empty?: JSX.Element
  /** Renderable diffs and their change kinds, computed once by the review model. */
  diffs: FileDiffInfo[]
  kinds: ReturnType<typeof reviewDiffKinds>
  /** Labels for opened untracked folders in the change tree. */
  folderLabels?: ReadonlyMap<string, string>
  status: ReviewDiffView["status"]
  diffVersion?: number
  loadDiff?: (path: string, version?: number) => Promise<RenderDiff | undefined>
  readFile: ReviewModel["readFile"]
  activeFile?: string
  onSelectFile: (path: string) => void
  diffStyle: SessionReviewDiffStyle
  onDiffStyleChange?: (style: SessionReviewDiffStyle) => void
  state: ReviewPanelState
  onLineComment?: (comment: SessionReviewLineComment) => void
  onLineCommentUpdate?: (comment: SessionReviewCommentUpdate) => void
  onLineCommentDelete?: (comment: SessionReviewCommentDelete) => void
  lineCommentActions?: SessionReviewCommentActions
  comments?: SessionReviewComment[]
  focusedComment?: SessionReviewFocus | null
  onFocusedCommentChange?: (focus: SessionReviewFocus | null) => void
}

/** The desktop review panel. */
export default function ReviewPanelContent(props: {
  review: ReviewModel
  session: MountedSession
  diffStyle: SessionReviewDiffStyle
  onDiffStyleChange: (style: SessionReviewDiffStyle) => void
  expandMode: SessionReviewExpandMode
  onExpandModeChange: (mode: SessionReviewExpandMode) => void
}) {
  const panel = usePanel()
  return (
    <ReviewPanel
      session={props.session}
      screen={props.review.screen}
      title={<ReviewTitle review={props.review} />}
      empty={<ReviewPanelEmpty review={props.review} />}
      diffs={props.review.renderable}
      kinds={props.review.kinds}
      folderLabels={props.review.folderLabels}
      status={props.review.diff.status}
      diffVersion={props.review.diffVersion}
      loadDiff={props.review.loadDiff}
      readFile={props.review.readFile}
      activeFile={props.review.activeFile}
      onSelectFile={props.review.focusFile}
      diffStyle={props.diffStyle}
      onDiffStyleChange={props.onDiffStyleChange}
      state={{
        sidebar: panel.sidebar,
        filter: props.review.filter,
        setFilter: props.review.setFilter,
        expandMode: () => props.expandMode,
        setExpandMode: props.onExpandModeChange,
      }}
      onLineComment={props.review.comments.add}
      onLineCommentUpdate={props.review.comments.update}
      onLineCommentDelete={props.review.comments.remove}
      lineCommentActions={props.review.comments.actions}
      comments={props.review.comments.all()}
      focusedComment={props.review.comments.focus()}
      onFocusedCommentChange={props.review.comments.changeFocus}
    />
  )
}
function ReviewPanel(props: ReviewPanelProps) {
  const ctx = usePlugin<typeof Review>()
  const openIn = () => {
    const live = ctx.use(OpenInApp)()
    return live.status === "active" ? live.value : undefined
  }
  const diffs = () => props.diffs
  // 搜索框一有输入就要切到筛选列表；冻结首渲染会让筛选永远不生效。
  const searching = props.state.filter().trim().length > 0

  // A folder row opens in the change tree; searches and the preview list files only.
  const filteredFiles = useMemo(() => {
    const files = diffs().map((diff) => diff.file)
    if (!searching) return files
    return filterReviewFiles(
      files.filter((file) => !isReviewFolder(file)),
      props.state.filter(),
    )
  }, [searching, props.diffs, props.state])
  const navigationFiles = useMemo(
    () => (searching ? filteredFiles : sortReviewPaths(filteredFiles.filter((file) => !isReviewFolder(file)))),
    [searching, filteredFiles],
  )
  const kinds = () => props.kinds
  // Changes-only trees omit "M" — every row is already a change; A/D stay visible.
  const treeKinds = new Map([...kinds()].filter(([, kind]) => kind !== "mix"))
  const activeDiff = useMemo(() => {
    // A focused comment takes over the preview until the preview applies it and
    // clears the focus; the owner then persists the file as the active selection.
    const focus = props.focusedComment
    if (focus && diffs().some((diff) => diff.file === focus.file)) return focus.file
    const active = props.activeFile
    if (searching) return active
    const files = navigationFiles
    if (active && files.includes(active)) return active
    return files[0]
  }, [searching, navigationFiles, props.diffs, props.activeFile, props.focusedComment])
  const sourceActiveItem = useMemo(
    () => diffs().find((diff) => diff.file === activeDiff),
    [activeDiff, props.diffs],
  )
  const detailSource = useMemo(() => {
    const diff = sourceActiveItem
    const load = props.loadDiff
    if (!diff || !load || !reviewDiffNeedsLoad(diff)) return undefined
    return {
      diff,
      load,
      version: props.diffVersion,
    }
  }, [sourceActiveItem])
  const [loadedDiff] = useResource(detailSource, async (source) => {
    if (!source) return undefined
    const { diff, load, version } = source
    const value = await load(diff.file, version)
    if (value?.file !== diff.file) return undefined
    return {
      source: diff,
      version,
      value,
    }
  })
  const activeItem = useMemo(() => {
    const source = sourceActiveItem
    if (loadedDiff.state !== "ready") return source
    const loaded = loadedDiff.latest
    if (loaded && loaded.source === source && loaded.version === props.diffVersion) return loaded.value
    return source
  }, [sourceActiveItem])
  const openInValue = openIn()
  return (
    <SessionReviewV2
      title={props.title}
      stats={<DiffChanges changes={diffs()} />}
      empty={props.empty}
      sidebarOpen={props.state.sidebar.opened()}
      sidebarToggle={
        <SessionReviewV2SidebarToggle opened={props.state.sidebar.opened()} onToggle={props.state.sidebar.toggle} />
      }
      toolbarAction={
        openInValue &&
        createElement(openInValue.Button, {
          screen: props.screen,
          session: props.session,
        })
      }
      sidebar={
        // Always mounted: the sidebar header hosts the changes-mode dropdown,
        // which must stay reachable when the current mode has zero diffs.
        <ReviewPanelSidebar
          screen={props.screen}
          session={props.session}
          title={props.title}
          state={props.state}
          status={props.status}
          onSelectFile={props.onSelectFile}
          diffs={diffs()}
          filteredFiles={filteredFiles}
          searching={searching}
          kinds={treeKinds}
          folderLabels={props.folderLabels}
          activeDiff={activeDiff}
        />
      }
      activeFile={activeDiff}
      files={navigationFiles}
      onSelectFile={props.onSelectFile}
      diffStyle={props.diffStyle}
      onDiffStyleChange={props.onDiffStyleChange}
      expandMode={props.state.expandMode()}
      onExpandModeChange={props.state.setExpandMode}
      hasDiffs={diffs().length > 0}
      preview={
        // Key on the file path, not the diff object identity, so refreshed diff data
        // updates the mounted preview instead of remounting the whole viewer.
        activeDiff && activeItem ? (
          <SessionReviewFilePreviewV2
            file={activeDiff}
            diff={activeItem}
            diffStyle={props.diffStyle}
            expandMode={props.state.expandMode()}
            readFile={props.readFile}
            onLineComment={props.onLineComment}
            onLineCommentUpdate={props.onLineCommentUpdate}
            onLineCommentDelete={props.onLineCommentDelete}
            lineCommentActions={props.lineCommentActions}
            comments={props.comments}
            focusedComment={props.focusedComment}
            onFocusedCommentChange={props.onFocusedCommentChange}
          />
        ) : undefined
      }
    />
  )
}
function ReviewPanelSidebar(props: {
  screen: SessionScreen
  session: MountedSession
  title?: JSX.Element
  state: ReviewPanelState
  status: ReviewDiffView["status"]
  onSelectFile: (path: string) => void
  diffs: RenderDiff[]
  filteredFiles: string[]
  searching: boolean
  kinds: ReturnType<typeof reviewDiffKinds>
  folderLabels?: ReadonlyMap<string, string>
  activeDiff: string | undefined
}) {
  const ctx = usePlugin<typeof Review>()

  // The file plugin draws the change tree; while it is unavailable the list stays empty.
  const views = () => {
    const tree = ctx.use(FileTree)()
    return tree.status === "active" ? tree.value : undefined
  }
  const viewsValue = views()
  const [explicitHighlight, setExplicitHighlight] = useState<string | undefined>()
  const highlightedPath = useMemo(() => {
    if (!props.searching) return undefined
    const files = props.filteredFiles
    if (files.length === 0) return undefined
    const explicit = explicitHighlight
    if (explicit && files.includes(explicit)) return explicit
    return files[0]
  }, [explicitHighlight])
  const onFilterKeyDown: KeyboardEventHandler<HTMLInputElement> = (event) => {
    if (!props.searching) return
    applyFileListKeyDown(event.nativeEvent, props.filteredFiles, highlightedPath, {
      onHighlight: setExplicitHighlight,
      onSelect: props.onSelectFile,
    })
  }
  return (
    <SessionReviewV2Sidebar
      open={props.state.sidebar.opened()}
      transition={props.state.sidebar.transition()}
      title={props.title}
      stats={<DiffChanges changes={props.diffs} />}
      filter={props.state.filter()}
      onFilterChange={props.state.setFilter}
      onFilterKeyDown={onFilterKeyDown}
      width={props.state.sidebar.width()}
      onWidthChange={props.state.sidebar.resize}
      minWidth={SESSION_REVIEW_V2_SIDEBAR_WIDTH_MIN}
      maxWidth={SESSION_REVIEW_V2_SIDEBAR_WIDTH_MAX}
    >
      {props.status === "loading" ? (
        <div className="px-2 py-2 text-12-regular text-text-weak">
          {ctx.t("common.loading")}
          {ctx.t("common.loading.ellipsis")}
        </div>
      ) : props.status === "offline" ? (
        <div className="px-2 py-2 text-12-regular text-text-weak">{ctx.t("offline")}</div>
      ) : props.status === "error" ? (
        <div className="px-2 py-2 text-12-regular text-text-weak">{ctx.t("load.failed")}</div>
      ) : props.searching ? (
        props.filteredFiles.length > 0 ? (
          viewsValue &&
          createElement(viewsValue.List, {
            screen: props.screen,
            session: props.session,
            files: props.filteredFiles,
            kinds: props.kinds,
            active: props.activeDiff,
            highlighted: highlightedPath,
            onFileClick: (path: string) => {
              setExplicitHighlight(path)
              props.onSelectFile(path)
            },
          })
        ) : (
          <div className="px-2 py-2 text-12-regular text-text-weak">{ctx.t("palette.empty")}</div>
        )
      ) : (
        viewsValue &&
        createElement(viewsValue.Tree, {
          screen: props.screen,
          session: props.session,
          allowed: props.filteredFiles,
          kinds: props.kinds,
          labels: props.folderLabels,
          active: props.activeDiff,
          onFileClick: props.onSelectFile,
        })
      )}
    </SessionReviewV2Sidebar>
  )
}
