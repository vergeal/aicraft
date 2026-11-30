/** @jsxImportSource react */
import { createPortal } from "react-dom";
import { getDirectory, getFilename } from "@aicraft/util/path";
import type { SelectedLineRange } from "@pierre/diffs";
import { DiffChanges } from "@aicraft/ui/diff-changes";
import { FileIcon } from "@aicraft/ui/file-icon";
import { useFileComponent } from "@aicraft/ui/context/file";
import { useI18n } from "@aicraft/ui/context/i18n";
import { mediaKindFromPath } from "../../pierre/media";
import { cloneSelectedLineRange, previewSelectedLines } from "../../pierre/selection-bridge";
import type { FileDiffInfo } from "@aicraft/client/promise";
import type { PresentationFileContent, PresentationFileDiff } from "../../file-presentation";
import { useEffect, useMemo, useRef, useState, createElement } from "react";
import { normalize, text, type ViewDiff } from "../../components/session-diff";
import type { SessionReviewComment, SessionReviewCommentActions, SessionReviewCommentDelete, SessionReviewCommentUpdate, SessionReviewDiffStyle, SessionReviewFocus, SessionReviewLineComment } from "../../components/session-review";
import type { SessionReviewExpandMode } from "./session-review-v2";
import { createLineCommentControllerV2 } from "./line-comment-annotations-v2";
import { shouldVirtualizeReviewDiff } from "./session-review-file-preview-v2-virtualize";
import { LineCommentOverflowIcon } from "@aicraft/ui/line-comment";
import { Menu } from "@aicraft/ui/menu";
import "./session-review-v2.css"
type ReviewDiff = (PresentationFileDiff & {
  file: string;
}) | FileDiffInfo;
export type SessionReviewFilePreviewV2Props = {
  file: string;
  diff: ReviewDiff;
  diffStyle: SessionReviewDiffStyle;
  expandMode?: SessionReviewExpandMode;
  readFile?: (path: string) => Promise<PresentationFileContent | undefined>;
  onLineComment?: (comment: SessionReviewLineComment) => void;
  onLineCommentUpdate?: (comment: SessionReviewCommentUpdate) => void;
  onLineCommentDelete?: (comment: SessionReviewCommentDelete) => void;
  lineCommentActions?: SessionReviewCommentActions;
  comments?: SessionReviewComment[];
  focusedComment?: SessionReviewFocus | null;
  onFocusedCommentChange?: (focus: SessionReviewFocus | null) => void;
};
function statusLabel(status: ViewDiff["status"]) {
  if (status === "added") return "A";
  if (status === "deleted") return "D";
  return "M";
}
function statusType(status: ViewDiff["status"]) {
  if (status === "added") return "added";
  if (status === "deleted") return "deleted";
  return "modified";
}
function selectionSide(range: SelectedLineRange) {
  return range.endSide ?? range.side ?? "additions";
}
function selectionPreview(diff: ViewDiff, range: SelectedLineRange) {
  const side = selectionSide(range);
  const contents = text(diff, side);
  if (contents.length === 0) return undefined;
  return previewSelectedLines(contents, range);
}
function ReviewCommentMenu(props: {
  labels: SessionReviewCommentActions;
  onEdit: VoidFunction;
  onDelete: VoidFunction;
}) {
  return <div onMouseDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
      <Menu>
        <Menu.Trigger asChild>
          <button type="button" data-slot="line-comment-v2-overflow" aria-label={props.labels.moreLabel}>
            <LineCommentOverflowIcon />
          </button>
        </Menu.Trigger>
        {createPortal(<Menu.Content sideOffset={4}>
            <Menu.Item onSelect={props.onEdit}>{props.labels.editLabel}</Menu.Item>
            <Menu.Item onSelect={props.onDelete}>{props.labels.deleteLabel}</Menu.Item>
          </Menu.Content>, document.body)}
      </Menu>
    </div>;
}
export function SessionReviewFilePreviewV2(props: SessionReviewFilePreviewV2Props) {
  const i18n = useI18n();
  const fileComponent = useFileComponent();
  const scrollRef = useRef<HTMLDivElement>(null);
  const focusToken = useRef(0);
  // The comment UI reads its own state between renders, so it lives in a ref the controller can mutate.
  const [selection, setSelection] = useState<SelectedLineRange | null>(null);
  const [commenting, setCommenting] = useState<SelectedLineRange | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const view = useMemo(() => ({
    ...normalize(props.diff),
    preloaded: "preloaded" in props.diff ? props.diff.preloaded : undefined
  }), [props.diff]);
  const diffCanRender = useMemo(() => view.additions !== 0 || view.deletions !== 0, [view]);
  const mediaKind = useMemo(() => mediaKindFromPath(props.file), [props.file]);
  const comments = useMemo(() => (props.comments ?? []).filter(comment => comment.file === props.file), [props.comments, props.file]);
  const commentedLines = useMemo(() => comments.map(comment => comment.selection), [comments]);
  const lineCommentsEnabled = props.onLineComment != null;
  const commentsUi = createLineCommentControllerV2<SessionReviewComment>({
    comments: () => comments,
    label: i18n.t("ui.lineComment.submit"),
    draftKey: () => props.file,
    state: {
      opened: () => opened,
      setOpened,
      selected: () => selection,
      setSelected: setSelection,
      commenting: () => commenting,
      setCommenting,
    },
    getSide: selectionSide,
    onSubmit: ({
      comment,
      selection
    }) => {
      props.onLineComment?.({
        file: props.file,
        selection,
        comment,
        preview: selectionPreview(view, selection)
      });
    },
    onUpdate: ({
      id,
      comment,
      selection
    }) => {
      props.onLineCommentUpdate?.({
        id,
        file: props.file,
        selection,
        comment,
        preview: selectionPreview(view, selection)
      });
    },
    onDelete: comment => {
      props.onLineCommentDelete?.({
        id: comment.id,
        file: props.file
      });
    },
    editSubmitLabel: props.lineCommentActions?.saveLabel,
    renderCommentActions: props.lineCommentActions ? (comment, controls) => <ReviewCommentMenu labels={props.lineCommentActions!} onEdit={controls.edit} onDelete={controls.remove} /> : undefined
  });
  useEffect(() => {
    return () => {
      focusToken.current++;
    };
  }, []);
  useEffect(() => {
    const focus = props.focusedComment;
    if (!focus) return;
    if (focus.file !== props.file) {
      // The focused file has no mounted preview (e.g. not in the current diff
      // set); clear the focus anyway so it cannot hijack a later diff refresh.
      // Clear unconditionally so an unavailable file cannot retain stale focus.
      ;
      const token = focusToken.current;
      requestAnimationFrame(() => {
        if (token !== focusToken.current) return;
        props.onFocusedCommentChange?.(null);
      });
      return;
    }
    setOpened(focus.id);
    const comment = (props.comments ?? []).find(item => item.file === focus.file && item.id === focus.id);
    setSelection(comment ? cloneSelectedLineRange(comment.selection) : null);

    // The diff renders asynchronously, so poll for the comment anchor before scrolling; clear the focus once handled
    // so revisiting the file does not re-open a stale comment.
    focusToken.current++;
    const token = focusToken.current;
    {
      const scrollTo = (attempt: number) => {
        if (token !== focusToken.current) return;
        const anchor = scrollRef.current?.querySelector(`[data-comment-id="${focus.id}"]`);
        if (anchor instanceof HTMLElement) {
          anchor.scrollIntoView({
            block: "center"
          });
          return;
        }
        if (attempt >= 120) return;
        requestAnimationFrame(() => scrollTo(attempt + 1));
      };
      requestAnimationFrame(() => scrollTo(0));
      requestAnimationFrame(() => {
        if (token !== focusToken.current) return;
        props.onFocusedCommentChange?.(null);
      });
    }
  }, [props.focusedComment, props.file, props.comments, props.onFocusedCommentChange]);
  const diffViewer = () => createElement(fileComponent, {
    mode: "diff",
    fileDiff: view.fileDiff,
    preloadedDiff: view.preloaded,
    diffStyle: props.diffStyle,
    expandUnchanged: props.expandMode === "expand",
    virtualize: shouldVirtualizeReviewDiff({
      additionLines: view.fileDiff.additionLines.length,
      deletionLines: view.fileDiff.deletionLines.length
    }),
    hunkSeparators: view.fileDiff.isPartial ? "simple" : "line-info-basic",
    enableLineSelection: lineCommentsEnabled,
    enableGutterUtility: lineCommentsEnabled,
    onLineSelected: (range: SelectedLineRange | null) => {
      if (!lineCommentsEnabled) return;
      commentsUi.onLineSelected(range);
    },
    onLineSelectionEnd: (range: SelectedLineRange | null) => {
      if (!lineCommentsEnabled) return;
      commentsUi.onLineSelectionEnd(range);
    },
    onLineNumberSelectionEnd: commentsUi.onLineNumberSelectionEnd,
    annotations: commentsUi.annotations(),
    renderAnnotation: commentsUi.renderAnnotation,
    renderGutterUtility: lineCommentsEnabled ? commentsUi.renderGutterUtility : undefined,
    selectedLines: selection,
    commentedLines: commentedLines,
    media: {
      mode: "auto",
      path: props.file,
      deleted: view.status === "deleted",
      readFile: view.status === "deleted" ? undefined : props.readFile
    }
  });
  return <>
      <div data-slot="session-review-v2-file-header">
        <div data-slot="session-review-v2-file-title">
          <div data-slot="session-review-v2-file-status" data-type={statusType(view.status)}>
            {statusLabel(view.status)}
          </div>
          <FileIcon node={{
          path: props.file,
          type: "file"
        }} />
          <span data-slot="session-review-v2-file-name">{getFilename(props.file)}</span>
          {props.file.includes("/") && <span data-slot="session-review-v2-file-path">{getDirectory(props.file)}</span>}
        </div>
        <div data-slot="session-review-v2-file-diff">
          <DiffChanges changes={view} />
        </div>
      </div>
      <div ref={scrollRef} data-slot="session-review-v2-diff-scroll">
        {diffCanRender || mediaKind ? diffViewer() : <div data-slot="session-review-v2-empty">
            <span className="text-12-regular text-text-weak">{i18n.t("ui.fileMedia.binary.title")}</span>
          </div>}
      </div>
    </>;
}