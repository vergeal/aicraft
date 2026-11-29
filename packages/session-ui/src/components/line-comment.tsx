/** @jsxImportSource react */
import { useFilteredList } from "@aicraft/ui/hooks"
import { getDirectory, getFilename } from "@aicraft/util/path"
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { Button } from "@aicraft/ui/button"
import { FileIcon } from "@aicraft/ui/file-icon"
import { Icon } from "@aicraft/ui/icon"
import { installLineCommentStyles } from "./line-comment-styles"
import { useI18n } from "@aicraft/ui/context/i18n"

installLineCommentStyles()

export type LineCommentVariant = "default" | "editor"

function InlineGlyph(props: { icon: "comment" | "plus" }) {
  return (
    <svg data-slot="line-comment-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      {props.icon === "comment" ? (
        <path d="M16.25 3.75H3.75V16.25L6.875 14.4643H16.25V3.75Z" stroke="currentColor" strokeLinecap="square" />
      ) : (
        <path
          d="M10 5.41699V10.0003M10 10.0003V14.5837M10 10.0003H5.4165M10 10.0003H14.5832"
          stroke="currentColor"
          strokeLinecap="square"
        />
      )}
    </svg>
  )
}

export type LineCommentAnchorProps = {
  id?: string
  top?: number
  inline?: boolean
  hideButton?: boolean
  open: boolean
  variant?: LineCommentVariant
  icon?: "comment" | "plus"
  buttonLabel?: string
  onClick?: (event: MouseEvent) => void
  onMouseEnter?: (event: MouseEvent) => void
  onPopoverFocusOut?: (event: React.FocusEvent) => void
  class?: string
  popoverClass?: string
  children?: ReactNode
}

export const LineCommentAnchor = (props: LineCommentAnchorProps) => {
  const hidden = !props.inline && props.top === undefined
  const variant = props.variant ?? "default"
  const icon = props.icon ?? "comment"
  const inlineBody = props.inline && props.hideButton
  return (
    <div
      data-component="line-comment"
      data-prevent-autofocus=""
      data-variant={variant}
      data-comment-id={props.id}
      data-open={props.open ? "" : undefined}
      data-inline={props.inline ? "" : undefined}
      className={props.class}
      style={
        props.inline
          ? undefined
          : {
              top: `${props.top ?? 0}px`,
              opacity: hidden ? 0 : 1,
              pointerEvents: hidden ? "none" : "auto",
            }
      }
    >
      {inlineBody ? (
        <div
          data-slot="line-comment-popover"
          data-inline-body=""
          className={props.popoverClass}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={props.onClick}
          onMouseEnter={props.onMouseEnter}
          onBlur={props.onPopoverFocusOut}
        >
          {props.children}
        </div>
      ) : (
        <>
          <button
            type="button"
            aria-label={props.buttonLabel}
            data-slot="line-comment-button"
            onMouseDown={(event) => event.stopPropagation()}
            onMouseUp={(event) => event.stopPropagation()}
            onClick={props.onClick}
            onMouseEnter={props.onMouseEnter}
          >
            {props.inline ? (
              <InlineGlyph icon={icon} />
            ) : (
              <Icon name={icon === "plus" ? "plus-small" : "comment"} size="small" />
            )}
          </button>
          {props.open && (
            <div
              data-slot="line-comment-popover"
              className={props.popoverClass}
              onMouseDown={(event) => event.stopPropagation()}
              onBlur={props.onPopoverFocusOut}
            >
              {props.children}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export type LineCommentProps = Omit<LineCommentAnchorProps, "children" | "variant"> & {
  comment: ReactNode
  selection: ReactNode
  actions?: ReactNode
}

export const LineComment = (props: LineCommentProps) => {
  const i18n = useI18n()
  const { comment, selection, actions, ...rest } = props
  return (
    <LineCommentAnchor {...rest} variant="default" hideButton={props.inline}>
      <div data-slot="line-comment-content">
        <div data-slot="line-comment-head">
          <div data-slot="line-comment-text">{comment}</div>
          {actions && <div data-slot="line-comment-tools">{actions}</div>}
        </div>
        <div data-slot="line-comment-label">
          {i18n.t("ui.lineComment.label.prefix")}
          {selection}
          {i18n.t("ui.lineComment.label.suffix")}
        </div>
      </div>
    </LineCommentAnchor>
  )
}

export type LineCommentEditorProps = Omit<LineCommentAnchorProps, "children" | "open" | "variant" | "onClick"> & {
  value: string
  selection: ReactNode
  onInput: (value: string) => void
  onCancel: VoidFunction
  onSubmit: (value: string) => void
  placeholder?: string
  rows?: number
  autofocus?: boolean
  cancelLabel?: string
  submitLabel?: string
  mention?: {
    items: (query: string) => string[] | Promise<string[]>
  }
}

export const LineCommentEditor = (props: LineCommentEditorProps) => {
  const i18n = useI18n()
  const {
    value,
    selection,
    onInput,
    onCancel,
    onSubmit,
    placeholder,
    rows,
    autofocus,
    cancelLabel,
    submitLabel,
    mention: mentionSource,
    ...rest
  } = props
  const textarea = useRef<HTMLTextAreaElement>(null)

  const mention = useFilteredList<{ path: string }>({
    items: async (query) => {
      if (!mentionSource) return []
      if (!query.trim()) return []
      const paths = await mentionSource.items(query)
      return paths.map((path) => ({ path }))
    },
    key: (item) => item.path,
    filterKeys: ["path"],
    skipFilter: () => true,
    onSelect: (item) => selectMention(item),
  })

  const focus = () => textarea.current?.focus()

  // The mention popup opens on the `@` the caret sits in and closes when the caret leaves it.
  const currentMention = () => {
    const element = textarea.current
    if (!element || !mentionSource) return
    if (element.selectionStart !== element.selectionEnd) return
    const end = element.selectionStart
    const match = element.value.slice(0, end).match(/@(\S*)$/)
    if (!match) return
    return {
      query: match[1] ?? "",
      start: end - match[0].length,
      end,
    }
  }
  const [open, setOpen] = useState(false)
  const closeMention = () => {
    setOpen(false)
    mention.clear()
  }
  const syncMention = () => {
    const item = currentMention()
    if (!item) {
      closeMention()
      return
    }
    setOpen(true)
    mention.onInput(item.query)
  }

  function selectMention(item: { path: string } | undefined) {
    if (!item) return
    const element = textarea.current
    const query = currentMention()
    if (!element || !query) return
    const next = `${element.value.slice(0, query.start)}@${item.path} ${element.value.slice(query.end)}`
    const cursor = query.start + item.path.length + 2
    onInput(next)
    closeMention()
    requestAnimationFrame(() => {
      element.focus()
      element.setSelectionRange(cursor, cursor)
    })
  }

  const selectActiveMention = () => {
    const items = mention.flat
    if (items.length === 0) return
    const active = mention.active
    selectMention(items.find((item) => item.path === active) ?? items[0])
  }

  const submit = () => {
    const text = value.trim()
    if (!text) return
    onSubmit(text)
  }

  // The editor owns the caret when it mounts, unless the caller says otherwise.
  useEffect(() => {
    if (autofocus === false) return
    requestAnimationFrame(focus)
  }, [autofocus])

  const hold = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
  }
  const click = (fn: VoidFunction) => (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    fn()
  }
  const items = mention.flat
  return (
    <LineCommentAnchor {...rest} open variant="editor" hideButton={props.inline} onClick={() => focus()}>
      <div data-slot="line-comment-editor">
        <textarea
          ref={textarea}
          data-slot="line-comment-textarea"
          dir="auto"
          rows={rows ?? 3}
          placeholder={placeholder ?? i18n.t("ui.lineComment.placeholder")}
          value={value}
          style={{ unicodeBidi: "plaintext", textAlign: "start" }}
          onChange={(e) => {
            onInput(e.currentTarget.value)
            syncMention()
          }}
          onClick={() => syncMention()}
          onSelect={() => syncMention()}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
            e.stopPropagation()
            if (open) {
              if (e.key === "Escape") {
                e.preventDefault()
                closeMention()
                return
              }
              if (e.key === "Tab") {
                if (items.length === 0) return
                e.preventDefault()
                selectActiveMention()
                return
              }
              const nav = e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "Enter"
              const ctrlNav =
                e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && (e.key === "n" || e.key === "p")
              if ((nav || ctrlNav) && items.length > 0) {
                mention.onKeyDown(e.nativeEvent)
                e.preventDefault()
                return
              }
            }
            if (e.key === "Escape") {
              e.preventDefault()
              e.currentTarget.blur()
              onCancel()
              return
            }
            if (e.key !== "Enter") return
            if (e.shiftKey) return
            e.preventDefault()
            submit()
          }}
        />
        {open && items.length > 0 && (
          <div data-slot="line-comment-mention-list">
            {items.slice(0, 10).map((item) => {
              const directory = item.path.endsWith("/") ? item.path : getDirectory(item.path)
              const name = item.path.endsWith("/") ? "" : getFilename(item.path)
              return (
                <button
                  key={item.path}
                  type="button"
                  data-slot="line-comment-mention-item"
                  data-active={mention.active === item.path ? "" : undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => mention.setActive(item.path)}
                  onClick={() => selectMention(item)}
                >
                  <FileIcon node={{ path: item.path, type: "file" }} className="shrink-0 size-4" />
                  <div data-slot="line-comment-mention-path">
                    <span data-slot="line-comment-mention-dir">{directory}</span>
                    {name && <span data-slot="line-comment-mention-file">{name}</span>}
                  </div>
                </button>
              )
            })}
          </div>
        )}
        <div data-slot="line-comment-actions">
          <div data-slot="line-comment-editor-label">
            {i18n.t("ui.lineComment.editorLabel.prefix")}
            {selection}
            {i18n.t("ui.lineComment.editorLabel.suffix")}
          </div>
          {props.inline ? (
            <>
              <button
                type="button"
                data-slot="line-comment-action"
                data-variant="ghost"
                onMouseDown={hold}
                onClick={click(onCancel)}
              >
                {cancelLabel ?? i18n.t("ui.common.cancel")}
              </button>
              <button
                type="button"
                data-slot="line-comment-action"
                data-variant="primary"
                disabled={value.trim().length === 0}
                onMouseDown={hold}
                onClick={click(submit)}
              >
                {submitLabel ?? i18n.t("ui.lineComment.submit")}
              </button>
            </>
          ) : (
            <>
              <Button size="small" variant="ghost" onClick={onCancel}>
                {cancelLabel ?? i18n.t("ui.common.cancel")}
              </Button>
              <Button size="small" variant="contrast" disabled={value.trim().length === 0} onClick={submit}>
                {submitLabel ?? i18n.t("ui.lineComment.submit")}
              </Button>
            </>
          )}
        </div>
      </div>
    </LineCommentAnchor>
  )
}
