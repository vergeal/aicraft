/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { Accordion } from "@aicraft/ui/accordion"
import { Button } from "@aicraft/ui/button"
import { Menu } from "@aicraft/ui/menu"
import { SegmentedControl, SegmentedControlItem } from "@aicraft/ui/segmented-control"
import { DiffChanges } from "@aicraft/ui/diff-changes"
import { FileIcon } from "@aicraft/ui/file-icon"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { StickyAccordionHeader } from "@aicraft/ui/sticky-accordion-header"
import { Tooltip } from "@aicraft/ui/tooltip"
import { useFileComponent } from "@aicraft/ui/context/file"
import { useI18n } from "@aicraft/ui/context/i18n"
import { getDirectory, getFilename } from "@aicraft/util/path"
import { checksum } from "@aicraft/util/encode"
import { JSX, createElement, useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { FileDiffInfo } from "@aicraft/client/promise"
import type { PresentationFileContent, PresentationFileDiff } from "../file-presentation"
import { PreloadMultiFileDiffResult } from "@pierre/diffs/ssr"
import { type SelectedLineRange } from "@pierre/diffs"
import { mediaKindFromPath } from "../pierre/media"
import { cloneSelectedLineRange, previewSelectedLines } from "../pierre/selection-bridge"
import { createLineCommentController } from "./line-comment-annotations"
import type { LineCommentEditorProps } from "./line-comment"
import { normalize, text, type ViewDiff } from "./session-diff"

const MAX_DIFF_CHANGED_LINES = 500
const REVIEW_MOUNT_MARGIN = 300

export type SessionReviewDiffStyle = "unified" | "split"

export type SessionReviewComment = {
  id: string
  file: string
  selection: SelectedLineRange
  comment: string
}

export type SessionReviewLineComment = {
  file: string
  selection: SelectedLineRange
  comment: string
  preview?: string
}

export type SessionReviewCommentUpdate = SessionReviewLineComment & {
  id: string
}

export type SessionReviewCommentDelete = {
  id: string
  file: string
}

export type SessionReviewCommentActions = {
  moreLabel: string
  editLabel: string
  deleteLabel: string
  saveLabel: string
}

export type SessionReviewFocus = {
  file: string
  id: string
}

type RawReviewDiff = (PresentationFileDiff | FileDiffInfo) & {
  preloaded?: PreloadMultiFileDiffResult<unknown, undefined>
}

type ReviewDiff = ((PresentationFileDiff & {
  file: string
}) | FileDiffInfo) & {
  preloaded?: PreloadMultiFileDiffResult<unknown, undefined>
}

export interface SessionReviewProps {
  title?: JSX.Element
  empty?: JSX.Element
  split?: boolean
  diffStyle?: SessionReviewDiffStyle
  changeSummary?: boolean
  overflow?: "wrap" | "scroll"
  disableLineNumbers?: boolean
  onDiffStyleChange?: (diffStyle: SessionReviewDiffStyle) => void
  onDiffRendered?: VoidFunction
  onLineComment?: (comment: SessionReviewLineComment) => void
  onLineCommentUpdate?: (comment: SessionReviewCommentUpdate) => void
  onLineCommentDelete?: (comment: SessionReviewCommentDelete) => void
  lineCommentActions?: SessionReviewCommentActions
  comments?: SessionReviewComment[]
  focusedComment?: SessionReviewFocus | null
  onFocusedCommentChange?: (focus: SessionReviewFocus | null) => void
  focusedFile?: string
  open?: readonly string[]
  onOpenChange?: (open: string[]) => void
  scrollRef?: (el: HTMLDivElement | null) => void
  onScroll?: (event: React.UIEvent<HTMLDivElement>) => void
  class?: string
  classList?: Record<string, boolean | undefined>
  classes?: {
    root?: string
    header?: string
    container?: string
  }
  actions?: JSX.Element
  diffs: RawReviewDiff[]
  onViewFile?: (file: string) => void
  readFile?: (path: string) => Promise<PresentationFileContent | undefined>
  lineCommentMention?: LineCommentEditorProps["mention"]
}

function ReviewCommentMenu(props: {
  labels: SessionReviewCommentActions
  onEdit: VoidFunction
  onDelete: VoidFunction
}) {
  return (
    <div onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
      <Menu appearance="standard" gutter={4} placement="bottom-end">
        <Menu.Trigger asChild>
          <IconButton
            icon={<Icon name="dot-grid" />}
            variant="ghost"
            size="small"
            className="size-6 rounded-md"
            aria-label={props.labels.moreLabel}
          />
        </Menu.Trigger>
        {createPortal(
          <Menu.Content>
            <Menu.Item onSelect={props.onEdit}>{props.labels.editLabel}</Menu.Item>
            <Menu.Item onSelect={props.onDelete}>{props.labels.deleteLabel}</Menu.Item>
          </Menu.Content>,
          document.body,
        )}
      </Menu>
    </div>
  )
}

function diffId(file: string): string | undefined {
  const sum = checksum(file)
  if (!sum) return
  return `session-review-diff-${sum}`
}

type SessionReviewSelection = {
  file: string
  range: SelectedLineRange
}

type ReviewState = {
  open: string[]
  visible: Record<string, boolean | undefined>
  force: Record<string, boolean | undefined>
  selection: SessionReviewSelection | null
  commenting: SessionReviewSelection | null
  opened: SessionReviewFocus | null
}

export const SessionReview = (props: SessionReviewProps) => {
  const scroll = useRef<HTMLDivElement | null>(null)
  const focusToken = useRef(0)
  const frame = useRef<number | undefined>(undefined)
  const i18n = useI18n()
  const anchors = useRef(new Map<string, HTMLElement>())
  const nodes = useRef(new Map<string, HTMLDivElement>())
  const [state, setState] = useState<ReviewState>(() => ({
    open: [...(props.open ?? [])],
    visible: {},
    force: {},
    selection: null,
    commenting: null,
    opened: null,
  }))
  const update = (patch: Partial<ReviewState>) => setState((current) => ({ ...current, ...patch }))
  const open = props.open ?? state.open
  const selection = state.selection
  const commenting = state.commenting
  const opened = state.opened
  const itemsMap = useMemo(
    () =>
      Object.fromEntries(
        props.diffs
          .filter((diff): diff is ReviewDiff => diff.file !== undefined)
          .map((diff) => [
            diff.file,
            {
              ...normalize(diff),
              preloaded: diff.preloaded,
            },
          ]),
      ),
    [props.diffs],
  )
  const files = useMemo(() => props.diffs.map((diff) => diff.file!), [props.diffs])
  const grouped = useMemo(() => {
    const next = new Map<string, SessionReviewComment[]>()
    for (const comment of props.comments ?? []) {
      const list = next.get(comment.file)
      if (list) {
        list.push(comment)
        continue
      }
      next.set(comment.file, [comment])
    }
    return next
  }, [props.comments])
  const hasDiffs = files.length > 0

  // Rows inside the scroll margin are mounted; the rest keep a placeholder so the list keeps its height.
  const nodesRef = nodes.current
  const syncVisible = useCallback(() => {
    frame.current = undefined
    const root = scroll.current
    if (!root) return
    const rect = root.getBoundingClientRect()
    const top = rect.top - REVIEW_MOUNT_MARGIN
    const bottom = rect.bottom + REVIEW_MOUNT_MARGIN
    const current = new Set(open)
    const next: Record<string, boolean> = {}
    for (const [file, el] of nodesRef) {
      if (!current.has(file)) continue
      const box = el.getBoundingClientRect()
      if (box.bottom < top || box.top > bottom) continue
      next[file] = true
    }
    setState((previous) => {
      const prevKeys = Object.keys(previous.visible)
      const nextKeys = Object.keys(next)
      if (prevKeys.length === nextKeys.length && nextKeys.every((file) => previous.visible[file])) return previous
      return { ...previous, visible: next }
    })
  }, [nodesRef, open])
  const queue = useCallback(() => {
    if (frame.current !== undefined) return
    frame.current = requestAnimationFrame(syncVisible)
  }, [syncVisible])

  const pinned = (file: string) =>
    props.focusedComment?.file === file ||
    props.focusedFile === file ||
    selection?.file === file ||
    commenting?.file === file ||
    opened?.file === file
  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    queue()
    props.onScroll?.(event)
  }
  useEffect(() => {
    return () => {
      if (frame.current === undefined) return
      cancelAnimationFrame(frame.current)
    }
  }, [])
  useEffect(() => {
    queue()
  }, [files, queue])

  const handleChange = (next: string[]) => {
    props.onOpenChange?.(next)
    if (props.open === undefined) update({ open: next })
    queue()
  }
  const handleExpandOrCollapseAll = () => {
    handleChange(open.length > 0 ? [] : files)
  }
  // A focused comment opens its file, selects its range and centres the comment once its annotation has rendered.
  useEffect(() => {
    const focus = props.focusedComment
    if (!focus) return
    focusToken.current++
    const token = focusToken.current
    setState((previous) => ({
      ...previous,
      opened: focus,
      selection: (() => {
        const comment = (props.comments ?? []).find((c) => c.file === focus.file && c.id === focus.id)
        return comment
          ? {
              file: comment.file,
              range: cloneSelectedLineRange(comment.selection),
            }
          : previous.selection
      })(),
    }))
    const current = props.open ?? state.open
    if (!current.includes(focus.file)) handleChange([...current, focus.file])
    const scrollTo = (attempt: number) => {
      if (token !== focusToken.current) return
      const root = scroll.current
      if (!root) return
      const wrapper = anchors.current.get(focus.file)
      const anchor = wrapper?.querySelector(`[data-comment-id="${focus.id}"]`)
      const ready =
        anchor instanceof HTMLElement && anchor.style.pointerEvents !== "none" && anchor.style.opacity !== "0"
      const target = ready ? anchor : wrapper
      if (!target) {
        if (attempt >= 120) return
        requestAnimationFrame(() => scrollTo(attempt + 1))
        return
      }
      const rootRect = root.getBoundingClientRect()
      const targetRect = target.getBoundingClientRect()
      const offset = targetRect.top - rootRect.top
      const next = root.scrollTop + offset - rootRect.height / 2 + targetRect.height / 2
      root.scrollTop = Math.max(0, next)
      if (ready) return
      if (attempt >= 120) return
      requestAnimationFrame(() => scrollTo(attempt + 1))
    }
    requestAnimationFrame(() => scrollTo(0))
    requestAnimationFrame(() => props.onFocusedCommentChange?.(null))
  }, [props.focusedComment])

  return (
    <div data-component="session-review" className={clsx(props.class, props.classList)}>
      <div data-slot="session-review-header" className={props.classes?.header}>
        <div data-slot="session-review-title">
          {props.title === undefined ? i18n.t("ui.sessionReview.title") : props.title}
        </div>
        {hasDiffs && <DiffChanges appearance="standard" changes={props.diffs} />}
        <div data-slot="session-review-actions">
          {hasDiffs && props.onDiffStyleChange && (
            <SegmentedControl
              className="session-review-diff-style"
              value={props.diffStyle}
              onChange={(style) => {
                if (style !== "unified" && style !== "split") return
                props.onDiffStyleChange?.(style)
              }}
            >
              {(["unified", "split"] as const).map((style) => (
                <SegmentedControlItem key={style} value={style}>
                  <>
                    {i18n.t(style === "unified" ? "ui.sessionReview.diffStyle.unified" : "ui.sessionReview.diffStyle.split")}
                  </>
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          )}
          {hasDiffs && (
            <Button
              size="small"
              icon="chevron-grabber-vertical"
              className="shrink-0 whitespace-nowrap justify-start"
              onClick={handleExpandOrCollapseAll}
            >
              {open.length > 0 ? i18n.t("ui.sessionReview.collapseAll") : i18n.t("ui.sessionReview.expandAll")}
            </Button>
          )}
          {props.actions}
        </div>
      </div>

      <div
        data-slot="session-review-scroll"
        data-scrollable
        ref={(el) => {
          scroll.current = el
          props.scrollRef?.(el)
          queue()
        }}
        onScroll={handleScroll}
        className={clsx({ [props.classes?.root ?? ""]: !!props.classes?.root })}
      >
        <div data-slot="session-review-container" className={props.classes?.container}>
          {hasDiffs ? (
            <div data-slot="session-review-list" className="pb-6">
              <Accordion multiple value={open} onChange={handleChange}>
                {files.map((file) => (
                  <ReviewFile
                    key={file}
                    file={file}
                    diff={itemsMap[file]!}
                    preloaded={props.diffs.find((diff) => diff.file === file)?.preloaded}
                    expanded={open.includes(file)}
                    visible={!!state.visible[file] || pinned(file)}
                    force={!!state.force[file]}
                    comments={grouped.get(file) ?? []}
                    selection={selection}
                    commenting={commenting}
                    opened={opened}
                    props={props}
                    anchors={anchors.current}
                    nodes={nodes.current}
                    queue={queue}
                    forceRender={() => update({ force: { ...state.force, [file]: true } })}
                    onOpenedChange={(next) => update({ opened: next })}
                    onSelectionChange={(next) => update({ selection: next })}
                    onCommentingChange={(next) => update({ commenting: next })}
                  />
                ))}
              </Accordion>
            </div>
          ) : (
            props.empty
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * One file's accordion item. It is its own component because each file owns a comment controller and the memoized
 * values around it; a map cannot hold those hooks.
 */
function ReviewFile(props: {
  file: string
  diff: ViewDiff
  preloaded?: PreloadMultiFileDiffResult<unknown, undefined>
  expanded: boolean
  visible: boolean
  force: boolean
  comments: SessionReviewComment[]
  selection: SessionReviewSelection | null
  commenting: SessionReviewSelection | null
  opened: SessionReviewFocus | null
  props: SessionReviewProps
  anchors: Map<string, HTMLElement>
  nodes: Map<string, HTMLDivElement>
  queue: () => void
  forceRender: () => void
  onOpenedChange: (focus: SessionReviewFocus | null) => void
  onSelectionChange: (selection: SessionReviewSelection | null) => void
  onCommentingChange: (selection: SessionReviewSelection | null) => void
}) {
  const i18n = useI18n()
  const fileComponent = useFileComponent()
  const file = props.file
  const diff = props.diff
  const i18nProps = props.props
  const comments = props.comments
  const commentedLines = useMemo(() => comments.map((c) => c.selection), [comments])
  const selection = props.selection
  const commenting = props.commenting
  const opened = props.opened
  const selectedLines = selection && selection.file === file ? selection.range : null
  const draftRange = commenting && commenting.file === file ? commenting.range : null

  // binary files have empty diffs that we can't render
  const diffCanRender = diff.additions !== 0 || diff.deletions !== 0
  const beforeText = text(diff, "deletions")
  const afterText = text(diff, "additions")
  const changedLines = diff.additions + diff.deletions
  const mediaKind = useMemo(() => mediaKindFromPath(file), [file])
  const tooLarge = (() => {
    if (!props.expanded) return false
    if (props.force) return false
    if (mediaKind) return false
    return changedLines > MAX_DIFF_CHANGED_LINES
  })()
  const isAdded = diff.status === "added" || (beforeText.length === 0 && afterText.length > 0)
  const isDeleted = diff.status === "deleted" || (afterText.length === 0 && beforeText.length > 0)
  const selectionSide = (range: SelectedLineRange) => range.endSide ?? range.side ?? "additions"
  const selectionPreview = (range: SelectedLineRange) => {
    const side = selectionSide(range)
    const contents = text(diff, side)
    if (contents.length === 0) return undefined
    return previewSelectedLines(contents, range)
  }
  const commentsUi = createLineCommentController<SessionReviewComment>({
    comments: () => props.comments,
    label: i18n.t("ui.lineComment.submit"),
    draftKey: () => file,
    mention: i18nProps.lineCommentMention,
    state: {
      opened: () => {
        const current = opened
        if (!current || current.file !== file) return null
        return current.id
      },
      setOpened: (id) => props.onOpenedChange(id ? { file, id } : null),
      selected: () => selectedLines,
      setSelected: (range) => props.onSelectionChange(range ? { file, range } : null),
      commenting: () => draftRange,
      setCommenting: (range) => props.onCommentingChange(range ? { file, range } : null),
    },
    getSide: selectionSide,
    clearSelectionOnSelectionEndNull: false,
    onSubmit: ({ comment, selection }) => {
      i18nProps.onLineComment?.({
        file,
        selection,
        comment,
        preview: selectionPreview(selection),
      })
    },
    onUpdate: ({ id, comment, selection }) => {
      i18nProps.onLineCommentUpdate?.({
        id,
        file,
        selection,
        comment,
        preview: selectionPreview(selection),
      })
    },
    onDelete: (comment) => {
      i18nProps.onLineCommentDelete?.({
        id: comment.id,
        file,
      })
    },
    editSubmitLabel: i18nProps.lineCommentActions?.saveLabel,
    renderCommentActions: i18nProps.lineCommentActions
      ? (_comment, controls) => (
          <ReviewCommentMenu labels={i18nProps.lineCommentActions!} onEdit={controls.edit} onDelete={controls.remove} />
        )
      : undefined,
  })
  useEffect(() => {
    props.queue()
  }, [])
  useEffect(() => {
    return () => {
      props.anchors.delete(file)
      props.nodes.delete(file)
      props.queue()
    }
  }, [])
  const handleLineSelected = (range: SelectedLineRange | null) => {
    if (!i18nProps.onLineComment) return
    commentsUi.onLineSelected(range)
  }
  const handleLineSelectionEnd = (range: SelectedLineRange | null) => {
    if (!i18nProps.onLineComment) return
    commentsUi.onLineSelectionEnd(range)
  }
  const openFileLabel = i18n.t("ui.sessionReview.openFile")
  const changes = (summary = false) => (
    <>
      {isAdded ? (
        <div data-slot="session-review-change-group" data-type="added">
          <span data-slot="session-review-change" data-type="added">
            {i18n.t("ui.sessionReview.change.added")}
          </span>
          <DiffChanges appearance="standard" changes={diff} />
        </div>
      ) : isDeleted ? (
        <>
          <span data-slot="session-review-change" data-type="removed">
            {i18n.t("ui.sessionReview.change.removed")}
          </span>
          {summary && <DiffChanges appearance="standard" changes={diff} />}
        </>
      ) : mediaKind ? (
        <span data-slot="session-review-change" data-type="modified">
          {i18n.t("ui.sessionReview.change.modified")}
        </span>
      ) : (
        <DiffChanges appearance="standard" changes={diff} />
      )}
    </>
  )
  return (
    <Accordion.Item
      value={diffCanRender ? file : null!}
      id={diffId(file)}
      data-file={file}
      data-slot="session-review-accordion-item"
      data-selected={i18nProps.focusedFile === file ? "" : undefined}
    >
      <StickyAccordionHeader>
        <Accordion.Trigger disabled={!diffCanRender} className="cursor-default">
          <div data-slot="session-review-trigger-content">
            <div data-slot="session-review-file-info">
              <FileIcon
                node={{
                  path: file,
                  type: "file",
                }}
              />
              <div data-slot="session-review-file-name-container">
                {file.includes("/") && (
                  <span data-slot="session-review-directory">{`\u202A${getDirectory(file)}\u202C`}</span>
                )}
                <span data-slot="session-review-filename">{getFilename(file)}</span>
                {i18nProps.onViewFile && diffCanRender && !i18nProps.changeSummary && (
                  <Tooltip appearance="standard" value={<>{openFileLabel}</>} placement="top" gutter={4}>
                    <button
                      data-slot="session-review-view-button"
                      type="button"
                      aria-label={openFileLabel}
                      onClick={(e) => {
                        e.stopPropagation()
                        i18nProps.onViewFile?.(file)
                      }}
                    >
                      <Icon name="open-file" size="small" />
                    </button>
                  </Tooltip>
                )}
              </div>
            </div>
            <div data-slot="session-review-trigger-actions">
              {(!i18nProps.changeSummary || !diffCanRender) && changes()}
              {diffCanRender && (
                <span data-slot="session-review-diff-chevron">
                  <Icon name="chevron-down" size="small" />
                </span>
              )}
            </div>
          </div>
        </Accordion.Trigger>
      </StickyAccordionHeader>
      {i18nProps.changeSummary && props.expanded && (
        <div data-slot="session-review-change-summary">
          {changes(true)}
          {i18nProps.onViewFile && (
            <Button
              data-slot="session-review-summary-open-file"
              size="small"
              variant="ghost"
              icon="open-file"
              onClick={() => i18nProps.onViewFile?.(file)}
            >
              {openFileLabel}
            </Button>
          )}
        </div>
      )}
      <Accordion.Content data-slot="session-review-accordion-content">
        <div
          data-slot="session-review-diff-wrapper"
          ref={(el) => {
            if (el) props.anchors.set(file, el)
            if (el) props.nodes.set(file, el)
            props.queue()
          }}
        >
          {props.expanded ? (
            !props.visible && !tooLarge ? (
              <div
                data-slot="session-review-diff-placeholder"
                className="rounded-lg border border-v2-border-border-muted bg-background-stronger/40"
                style={{ height: "160px" }}
              />
            ) : tooLarge ? (
              <div data-slot="session-review-large-diff">
                <div data-slot="session-review-large-diff-title">{i18n.t("ui.sessionReview.largeDiff.title")}</div>
                <div data-slot="session-review-large-diff-meta">
                  {i18n.t("ui.sessionReview.largeDiff.meta", {
                    limit: MAX_DIFF_CHANGED_LINES.toLocaleString(),
                    current: changedLines.toLocaleString(),
                  })}
                </div>
                <div data-slot="session-review-large-diff-actions">
                  <Button size="normal" variant="neutral" onClick={() => props.forceRender()}>
                    {i18n.t("ui.sessionReview.largeDiff.renderAnyway")}
                  </Button>
                </div>
              </div>
            ) : (
              createElement(fileComponent, {
                mode: "diff",
                fileDiff: diff.fileDiff,
                preloadedDiff: props.preloaded,
                diffStyle: i18nProps.diffStyle,
                overflow: i18nProps.overflow ?? "wrap",
                disableLineNumbers: i18nProps.disableLineNumbers,
                onRendered: () => {
                  i18nProps.onDiffRendered?.()
                },
                enableLineSelection: i18nProps.onLineComment != null,
                enableGutterUtility: i18nProps.onLineComment != null,
                onLineSelected: handleLineSelected,
                onLineSelectionEnd: handleLineSelectionEnd,
                annotations: commentsUi.annotations(),
                renderAnnotation: commentsUi.renderAnnotation,
                renderGutterUtility: i18nProps.onLineComment ? commentsUi.renderGutterUtility : undefined,
                selectedLines,
                commentedLines,
                media: {
                  mode: "auto",
                  path: file,
                  deleted: diff.status === "deleted",
                  readFile: diff.status === "deleted" ? undefined : i18nProps.readFile,
                },
              })
            )
          ) : null}
        </div>
      </Accordion.Content>
    </Accordion.Item>
  )
}
