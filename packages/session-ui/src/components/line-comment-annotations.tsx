/** @jsxImportSource react */
import { type DiffLineAnnotation, type SelectedLineRange } from "@pierre/diffs"
import { type ReactNode, useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import { useI18n } from "@aicraft/ui/context/i18n"
import { createHoverCommentUtility } from "../pierre/comment-hover"
import { cloneSelectedLineRange, formatSelectedLineLabel, lineInSelectedRange } from "../pierre/selection-bridge"
import { LineComment, LineCommentEditor, type LineCommentEditorProps } from "./line-comment"

export type LineCommentAnnotationMeta<T> =
  | {
      kind: "comment"
      key: string
      comment: T
    }
  | {
      kind: "draft"
      key: string
      range: SelectedLineRange
    }

export type LineCommentAnnotation<T> = {
  lineNumber: number
  side?: "additions" | "deletions"
  metadata: LineCommentAnnotationMeta<T>
}

type LineCommentAnnotationsProps<T> = {
  comments: () => T[]
  getCommentId: (comment: T) => string
  getCommentSelection: (comment: T) => SelectedLineRange
  draftRange: () => SelectedLineRange | null
  draftKey: () => string
}

type LineCommentAnnotationsWithSideProps<T> = LineCommentAnnotationsProps<T> & {
  getSide: (range: SelectedLineRange) => "additions" | "deletions"
}

type HoverCommentLine = {
  lineNumber: number
  side?: "additions" | "deletions"
}

export type LineCommentStateProps<T> = {
  opened: () => T | null
  setOpened: (id: T | null) => void
  selected: () => SelectedLineRange | null
  setSelected: (range: SelectedLineRange | null) => void
  commenting: () => SelectedLineRange | null
  setCommenting: (range: SelectedLineRange | null) => void
  syncSelected?: (range: SelectedLineRange | null) => void
  hoverSelected?: (range: SelectedLineRange) => void
}

export type SavedLineComment = {
  id: string
  selection: SelectedLineRange
  comment: string
}

type LineCommentControllerProps<T extends SavedLineComment> = {
  comments: () => T[]
  draftKey: () => string
  label: string
  mention?: LineCommentEditorProps["mention"]
  state: LineCommentStateProps<string>
  onSubmit: (input: { comment: string; selection: SelectedLineRange }) => void
  onUpdate?: (input: { id: string; comment: string; selection: SelectedLineRange }) => void
  onDelete?: (comment: T) => void
  renderCommentActions?: (
    comment: T,
    controls: {
      edit: VoidFunction
      remove: VoidFunction
    },
  ) => ReactNode
  editSubmitLabel?: string
  onDraftPopoverFocusOut?: (event: React.FocusEvent) => void
  getHoverSelectedRange?: () => SelectedLineRange | null
  cancelDraftOnCommentToggle?: boolean
  clearSelectionOnSelectionEndNull?: boolean
}

type LineCommentControllerWithSideProps<T extends SavedLineComment> = LineCommentControllerProps<T> & {
  getSide: (range: SelectedLineRange) => "additions" | "deletions"
}

type CommentProps = {
  id?: string
  open: boolean
  comment: ReactNode
  selection: ReactNode
  actions?: ReactNode
  editor?: DraftProps
  onClick?: (event: React.MouseEvent) => void
  onMouseEnter?: (event: React.MouseEvent) => void
}

type DraftProps = {
  value: string
  selection: ReactNode
  mention?: LineCommentEditorProps["mention"]
  onInput: (value: string) => void
  onCancel: VoidFunction
  onSubmit: (value: string) => void
  onPopoverFocusOut?: (event: React.FocusEvent) => void
  cancelLabel?: string
  submitLabel?: string
}

/**
 * The change notification one annotation host needs: the note state changes outside React (pointer handlers, Pierre's
 * annotation callbacks), so each mounted host re-reads the view it renders instead of holding a stale copy.
 */
type Notifier = {
  subscribe: (listener: () => void) => () => void
  snapshot: () => number
  notify: () => void
}

function createNotifier(): Notifier {
  const listeners = new Set<() => void>()
  let version = 0
  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => version,
    notify: () => {
      version++
      for (const listener of listeners) listener()
    },
  }
}

type AnnotationNode<T, C, D> = {
  host: HTMLDivElement
  dispose: VoidFunction
  setMeta: (meta: LineCommentAnnotationMeta<T>) => void
}

type RendererConfig<T, C, D> = {
  renderComment: (comment: T) => C
  renderDraft: (range: SelectedLineRange) => D
  commentElement: (view: C) => ReactNode
  draftElement: (view: D) => ReactNode
}

/**
 * Generic host machinery shared by the inline and panel annotation renderers: each annotation key gets a detached DOM
 * host with its own React root, redrawn in place when Pierre re-renders the annotation. React opts into this by
 * `createRoot`, which is what makes a host Pierre may reparent stay mounted while its content updates.
 */
export function createLineCommentAnnotationRenderer<T, C, D>(props: RendererConfig<T, C, D> & { notifier?: Notifier }) {
  const nodes = new Map<string, AnnotationNode<T, C, D>>()
  const mount = (meta: LineCommentAnnotationMeta<T>) => {
    if (typeof document === "undefined") return
    const host = document.createElement("div")
    host.setAttribute("data-prevent-autofocus", "")
    let current = meta
    const notifier = createNotifier()
    const root = createRoot(host)
    const draw = () => {
      root.render(<AnnotationView config={props} meta={current} notifier={notifier} shared={props.notifier} />)
    }
    draw()
    const node: AnnotationNode<T, C, D> = {
      host,
      dispose: () => {
        root.unmount()
        notifier.notify()
      },
      setMeta: (next) => {
        current = next
        notifier.notify()
      },
    }
    nodes.set(meta.key, node)
    return node
  }
  const render = <
    A extends {
      metadata: LineCommentAnnotationMeta<T>
    },
  >(
    annotation: A,
  ) => {
    const meta = annotation.metadata
    const node = nodes.get(meta.key) ?? mount(meta)
    if (!node) return
    node.setMeta(meta)
    return node.host
  }
  const reconcile = <
    A extends {
      metadata: LineCommentAnnotationMeta<T>
    },
  >(
    annotations: A[],
  ) => {
    const next = new Set(annotations.map((annotation) => annotation.metadata.key))
    for (const [key, node] of nodes) {
      if (next.has(key)) continue
      node.dispose()
      nodes.delete(key)
    }
  }
  const cleanup = () => {
    for (const [, node] of nodes) node.dispose()
    nodes.clear()
  }
  return {
    render,
    reconcile,
    cleanup,
  }
}

/**
 * One annotation host's content. It subscribes to its own meta and to the note state, so a click that opens an editor
 * redraws the card without Pierre re-rendering the annotation.
 */
function AnnotationView<T, C, D>(props: {
  config: RendererConfig<T, C, D>
  meta: LineCommentAnnotationMeta<T>
  notifier: Notifier
  shared: Notifier | undefined
}) {
  useSyncExternalStore(props.notifier.subscribe, props.notifier.snapshot)
  const shared = props.shared
  // Hooks cannot be called conditionally, so the shared subscription is expressed as one store that may never fire.
  useSyncExternalStore(shared ? shared.subscribe : ignoreSubscribe, shared ? shared.snapshot : zero)
  const meta = props.meta
  if (meta.kind === "comment") return <>{props.config.commentElement(props.config.renderComment(meta.comment))}</>
  return <>{props.config.draftElement(props.config.renderDraft(meta.range))}</>
}

const noop = () => {}
function ignoreSubscribe() {
  return noop
}
function zero() {
  return 0
}

function lineCommentElement(view: CommentProps) {
  return view.editor ? (
    <LineCommentEditor
      inline
      id={view.id}
      value={view.editor.value}
      selection={view.editor.selection}
      onInput={view.editor.onInput}
      onCancel={view.editor.onCancel}
      onSubmit={view.editor.onSubmit}
      onPopoverFocusOut={view.editor.onPopoverFocusOut}
      cancelLabel={view.editor.cancelLabel}
      submitLabel={view.editor.submitLabel}
      mention={view.editor.mention}
    />
  ) : (
    <LineComment
      inline
      id={view.id}
      open={view.open}
      comment={view.comment}
      selection={view.selection}
      actions={view.actions}
      onClick={view.onClick}
      onMouseEnter={view.onMouseEnter}
    />
  )
}

function lineCommentDraftElement(view: DraftProps) {
  return (
    <LineCommentEditor
      inline
      value={view.value}
      selection={view.selection}
      onInput={view.onInput}
      onCancel={view.onCancel}
      onSubmit={view.onSubmit}
      onPopoverFocusOut={view.onPopoverFocusOut}
      mention={view.mention}
    />
  )
}

/**
 * The draft and edit state behind a comment UI. It is a plain object, not a hook: the file review renders one per file
 * inside a map, which a hook cannot do.
 */
export function createLineCommentState<T>(props: LineCommentStateProps<T>) {
  let draft = ""
  let editing: T | null = null
  const notifier = createNotifier()
  const changed = () => notifier.notify()
  const toRange = (range: SelectedLineRange | null) => (range ? cloneSelectedLineRange(range) : null)
  const setSelected = (range: SelectedLineRange | null) => {
    const next = toRange(range)
    props.setSelected(next)
    props.syncSelected?.(toRange(next))
    changed()
    return next
  }
  const setCommenting = (range: SelectedLineRange | null) => {
    const next = toRange(range)
    props.setCommenting(next)
    changed()
    return next
  }
  const setDraft = (value: string) => {
    draft = value
    changed()
  }
  const closeComment = () => {
    props.setOpened(null)
    changed()
  }
  const cancelDraft = () => {
    draft = ""
    editing = null
    setCommenting(null)
  }
  const reset = () => {
    draft = ""
    editing = null
    props.setOpened(null)
    props.setSelected(null)
    props.setCommenting(null)
    changed()
  }
  const openComment = (
    id: T,
    range: SelectedLineRange,
    options?: {
      cancelDraft?: boolean
    },
  ) => {
    if (options?.cancelDraft) cancelDraft()
    props.setOpened(id)
    setSelected(range)
    changed()
  }
  const toggleComment = (
    id: T,
    range: SelectedLineRange,
    options?: {
      cancelDraft?: boolean
    },
  ) => {
    if (options?.cancelDraft) cancelDraft()
    props.setOpened(props.opened() === id ? null : id)
    setSelected(range)
    changed()
  }
  const openDraft = (range: SelectedLineRange) => {
    const next = toRange(range)
    draft = ""
    editing = null
    props.setOpened(null)
    setSelected(next)
    setCommenting(next)
    changed()
  }
  const openEditor = (id: T, range: SelectedLineRange, value: string) => {
    props.setOpened(null)
    setSelected(range)
    props.setCommenting(null)
    editing = id
    draft = value
    changed()
  }
  const hoverComment = (range: SelectedLineRange) => {
    const next = toRange(range)
    if (!next) return
    if (props.hoverSelected) {
      props.hoverSelected(next)
      changed()
      return
    }
    setSelected(next)
  }
  return {
    notifier,
    draft: () => draft,
    setDraft,
    editing: () => editing,
    opened: props.opened,
    selected: props.selected,
    commenting: props.commenting,
    isOpen: (id: T) => props.opened() === id,
    isEditing: (id: T) => editing === id,
    closeComment,
    openComment,
    toggleComment,
    openDraft,
    openEditor,
    hoverComment,
    cancelDraft,
    select: setSelected,
    reset,
  }
}

export function createLineCommentController<T extends SavedLineComment>(
  props: LineCommentControllerWithSideProps<T>,
): {
  note: ReturnType<typeof createLineCommentState<string>>
  annotations: () => DiffLineAnnotation<LineCommentAnnotationMeta<T>>[]
  renderAnnotation: ReturnType<typeof createManagedLineCommentAnnotationRenderer<T, CommentProps, DraftProps>>["renderAnnotation"]
  renderGutterUtility: ReturnType<typeof createLineCommentGutterRenderer>
  onLineSelected: (range: SelectedLineRange | null) => void
  onLineSelectionEnd: (range: SelectedLineRange | null) => void
}
export function createLineCommentController<T extends SavedLineComment>(
  props: LineCommentControllerProps<T>,
): {
  note: ReturnType<typeof createLineCommentState<string>>
  annotations: () => LineCommentAnnotation<T>[]
  renderAnnotation: ReturnType<typeof createManagedLineCommentAnnotationRenderer<T, CommentProps, DraftProps>>["renderAnnotation"]
  renderGutterUtility: ReturnType<typeof createLineCommentGutterRenderer>
  onLineSelected: (range: SelectedLineRange | null) => void
  onLineSelectionEnd: (range: SelectedLineRange | null) => void
}
export function createLineCommentController<T extends SavedLineComment>(
  props: LineCommentControllerProps<T> | LineCommentControllerWithSideProps<T>,
) {
  const i18n = useI18n()
  const note = createLineCommentState<string>(props.state)
  const annotations =
    "getSide" in props
      ? createLineCommentAnnotations({
          comments: props.comments,
          getCommentId: (comment) => comment.id,
          getCommentSelection: (comment) => comment.selection,
          draftRange: note.commenting,
          draftKey: props.draftKey,
          getSide: props.getSide,
        })
      : createLineCommentAnnotations({
          comments: props.comments,
          getCommentId: (comment) => comment.id,
          getCommentSelection: (comment) => comment.selection,
          draftRange: note.commenting,
          draftKey: props.draftKey,
        })
  const { renderAnnotation } = createManagedLineCommentAnnotationRenderer<T, CommentProps, DraftProps>({
    annotations,
    commentElement: lineCommentElement,
    draftElement: lineCommentDraftElement,
    notifier: note.notifier,
    renderComment: (comment) => {
      const edit = () => note.openEditor(comment.id, comment.selection, comment.comment)
      const remove = () => {
        note.reset()
        props.onDelete?.(comment)
      }
      return {
        id: comment.id,
        open: note.isOpen(comment.id) || note.isEditing(comment.id),
        comment: comment.comment,
        selection: formatSelectedLineLabel(comment.selection, i18n.t),
        actions: props.renderCommentActions?.(comment, {
          edit,
          remove,
        }),
        editor: note.isEditing(comment.id)
          ? {
              value: note.draft(),
              selection: formatSelectedLineLabel(comment.selection, i18n.t),
              mention: props.mention,
              onInput: note.setDraft,
              onCancel: note.cancelDraft,
              onSubmit: (value: string) => {
                props.onUpdate?.({
                  id: comment.id,
                  comment: value,
                  selection: cloneSelectedLineRange(comment.selection),
                })
                note.cancelDraft()
              },
              submitLabel: props.editSubmitLabel,
            }
          : undefined,
        onMouseEnter: () => note.hoverComment(comment.selection),
        onClick: () => {
          if (note.isEditing(comment.id)) return
          note.toggleComment(comment.id, comment.selection, {
            cancelDraft: props.cancelDraftOnCommentToggle,
          })
        },
      }
    },
    renderDraft: (range) => ({
      value: note.draft(),
      selection: formatSelectedLineLabel(range, i18n.t),
      mention: props.mention,
      onInput: note.setDraft,
      onCancel: () => {
        note.cancelDraft()
        note.select(null)
      },
      onSubmit: (comment) => {
        props.onSubmit({
          comment,
          selection: cloneSelectedLineRange(range),
        })
        note.cancelDraft()
      },
      onPopoverFocusOut: props.onDraftPopoverFocusOut,
    }),
  })
  const renderGutterUtility = createLineCommentGutterRenderer({
    label: props.label,
    getSelectedRange: () => {
      if (note.opened()) return null
      return props.getHoverSelectedRange?.() ?? note.selected()
    },
    onOpenDraft: note.openDraft,
  })
  const onLineSelected = (range: SelectedLineRange | null) => {
    if (!range) {
      note.select(null)
      note.cancelDraft()
      return
    }
    note.select(range)
  }
  const onLineSelectionEnd = (range: SelectedLineRange | null) => {
    if (!range) {
      if (props.clearSelectionOnSelectionEndNull) note.select(null)
      note.cancelDraft()
      return
    }
    note.openDraft(range)
  }
  return {
    note,
    annotations,
    renderAnnotation,
    renderGutterUtility,
    onLineSelected,
    onLineSelectionEnd,
  }
}

export function createLineCommentAnnotations<T>(
  props: LineCommentAnnotationsWithSideProps<T>,
): () => DiffLineAnnotation<LineCommentAnnotationMeta<T>>[]
export function createLineCommentAnnotations<T>(props: LineCommentAnnotationsProps<T>): () => LineCommentAnnotation<T>[]
export function createLineCommentAnnotations<T>(
  props: LineCommentAnnotationsProps<T> | LineCommentAnnotationsWithSideProps<T>,
) {
  const line = (range: SelectedLineRange) => Math.max(range.start, range.end)
  if ("getSide" in props) {
    return () => {
      const list = props.comments().map((comment) => {
        const range = props.getCommentSelection(comment)
        return {
          side: props.getSide(range),
          lineNumber: line(range),
          metadata: {
            kind: "comment" as const,
            key: `comment:${props.getCommentId(comment)}`,
            comment,
          },
        }
      })
      const range = props.draftRange()
      if (!range) return list
      return [
        ...list,
        {
          side: props.getSide(range),
          lineNumber: line(range),
          metadata: {
            kind: "draft" as const,
            key: `draft:${props.draftKey()}`,
            range,
          },
        },
      ]
    }
  }
  return () => {
    const list = props.comments().map((comment) => {
      const range = props.getCommentSelection(comment)
      const entry: LineCommentAnnotation<T> = {
        lineNumber: line(range),
        metadata: {
          kind: "comment",
          key: `comment:${props.getCommentId(comment)}`,
          comment,
        },
      }
      return entry
    })
    const range = props.draftRange()
    if (!range) return list
    const draft: LineCommentAnnotation<T> = {
      lineNumber: line(range),
      metadata: {
        kind: "draft",
        key: `draft:${props.draftKey()}`,
        range,
      },
    }
    return [...list, draft]
  }
}

/**
 * Creates the annotation renderer for one review surface. The returned `renderAnnotation` is called by Pierre in the
 * middle of its own render pass, so reconciling happens on the caller's schedule rather than inside a React effect.
 */
export function createManagedLineCommentAnnotationRenderer<T, C, D>(props: {
  annotations: () => LineCommentAnnotation<T>[]
  renderComment: (comment: T) => C
  renderDraft: (range: SelectedLineRange) => D
  commentElement: (view: C) => ReactNode
  draftElement: (view: D) => ReactNode
  notifier?: Notifier
}) {
  const renderer = createLineCommentAnnotationRenderer<T, C, D>({
    renderComment: props.renderComment,
    renderDraft: props.renderDraft,
    commentElement: props.commentElement,
    draftElement: props.draftElement,
    notifier: props.notifier,
  })
  return {
    renderAnnotation: renderer.render,
    reconcile: () => renderer.reconcile(props.annotations()),
    cleanup: renderer.cleanup,
  }
}

export function createLineCommentGutterRenderer(props: {
  label: string
  getSelectedRange: () => SelectedLineRange | null
  onOpenDraft: (range: SelectedLineRange) => void
}) {
  return (getHoveredLine: () => HoverCommentLine | undefined) =>
    createHoverCommentUtility({
      label: props.label,
      getHoveredLine,
      onSelect: (hovered) => {
        const current = props.getSelectedRange()
        if (current && lineInSelectedRange(current, hovered.lineNumber, hovered.side)) {
          props.onOpenDraft(cloneSelectedLineRange(current))
          return
        }
        const range: SelectedLineRange = {
          start: hovered.lineNumber,
          end: hovered.lineNumber,
        }
        if (hovered.side) range.side = hovered.side
        props.onOpenDraft(range)
      },
    })
}
