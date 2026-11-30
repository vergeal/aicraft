/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, JSX, useEffect, useRef, useState, type ReactNode } from "react"
import { FileIcon } from "@aicraft/ui/file-icon"
import { useI18n } from "../../context/i18n"
import { useFilteredList } from "../../hooks"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Keybind } from "@aicraft/ui/keybind"
import { Tooltip } from "@aicraft/ui/tooltip"
import { Loader } from "@aicraft/ui/loader"
import check from "./quote-check.svg"
import "./line-comment.css"
/** Horizontal “more” glyph for the display-card overflow control (Figma outline-dots). */
export function LineCommentOverflowIcon(props: ComponentProps<"svg">) {
  return (
    <svg
      {...props}
      width={props.width ?? 16}
      height={props.height ?? 16}
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={props["aria-hidden"] ?? "true"}
    >
      <path d="M2.5 7.5H3.5V8.5H2.5V7.5Z" stroke="currentColor" />
      <path d="M7.5 7.5H8.5V8.5H7.5V7.5Z" stroke="currentColor" />
      <path d="M12.5 7.5H13.5V8.5H12.5V7.5Z" stroke="currentColor" />
    </svg>
  )
}
export interface LineCommentProps extends Omit<ComponentProps<"div">, "onClick"> {
  /** Main comment body (text or rich content). */
  comment: ReactNode
  /** Optional context under the comment, e.g. the page or element it is about. */
  selection?: JSX.Element
  /** Typically an overflow menu trigger; use `LineCommentOverflowIcon` inside `line-comment-v2-overflow`. */
  actions?: JSX.Element
  /** Opens the comment, e.g. its editor, from a click anywhere on the card. Keep a keyboard path in `actions`. */
  onOpen?: VoidFunction
}
export function LineComment({ comment, selection, actions, onOpen, className, ...rest }: LineCommentProps) {
  return (
    <div
      {...rest}
      data-component="line-comment-v2"
      data-variant="display"
      data-clickable={onOpen ? "" : undefined}
      onClick={() => onOpen?.()}
      className={clsx(className)}
    >
      <div data-slot="line-comment-v2-shell">
        <div data-slot="line-comment-v2-column">
          <div data-slot="line-comment-v2-text">{comment}</div>
          {selection && <div data-slot="line-comment-v2-meta">{selection}</div>}
        </div>
        {actions && <div data-slot="line-comment-v2-tools">{actions}</div>}
      </div>
    </div>
  )
}
export type LineCommentEditorMention = {
  items: (query: string) => string[] | Promise<string[]>
}
export interface LineCommentEditorProps extends Omit<ComponentProps<"div">, "children" | "onInput" | "onSubmit"> {
  /** Accessible name of the text field (default: “Comment”). */
  label?: string
  value: string
  onInput: (value: string) => void
  onCancel: () => void
  onSubmit: (value: string) => void
  /** Optional context in the footer, or above the input in the compact variant. */
  selection?: JSX.Element
  /** Compact layout with a growing input and inline action. */
  variant?: "default" | "compact"
  placeholder?: string
  rows?: number
  cancelLabel?: string
  submitLabel?: string
  autofocus?: boolean
  /** Submit an empty value too, such as to clear a comment that exists (default: false). Compact empty actions otherwise cancel. */
  allowEmpty?: boolean
  mention?: LineCommentEditorMention
  /** Compact editor action on Mod+Enter or modifier-click. */
  alternateSubmit?: {
    label: string
    keys: string[]
    disabled?: boolean
    onSubmit: (value: string) => void
  }
  /** Keep the draft read-only and prevent duplicate actions while its submission settles. */
  submitting?: boolean
}
function pathFilename(path: string) {
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"))
  return index === -1 ? path : path.slice(index + 1)
}
function pathDirectory(path: string) {
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"))
  return index === -1 ? "" : path.slice(0, index + 1)
}
export function LineCommentEditor({
  label,
  value,
  onInput,
  onCancel,
  onSubmit,
  selection,
  variant,
  placeholder,
  rows,
  cancelLabel,
  submitLabel,
  autofocus,
  allowEmpty,
  mention,
  alternateSubmit,
  submitting,
  className,
  ...rest
}: LineCommentEditorProps) {
  const i18n = useI18n()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [alternate, setAlternate] = useState(false)
  const canSubmit = () => !!allowEmpty || value.trim().length > 0
  const compactCancel = () => !canSubmit()
  const alternateActive = () => !!alternateSubmit && alternate
  const compactLabel = () =>
    alternateActive()
      ? alternateSubmit!.label
      : compactCancel()
        ? (cancelLabel ?? i18n.t("ui.lineComment.cancel"))
        : (submitLabel ?? i18n.t("ui.lineComment.submit"))
  useEffect(() => {
    if (variant !== "compact" || !alternateSubmit) return
    const update = (event: globalThis.KeyboardEvent) => setAlternate(modified(event))

    // Capture modifier releases; the textarea stops key propagation.
    document.addEventListener("keydown", update, { capture: true })
    document.addEventListener("keyup", update, { capture: true })
    const reset = () => setAlternate(false)
    window.addEventListener("blur", reset)
    return () => {
      document.removeEventListener("keydown", update, { capture: true })
      document.removeEventListener("keyup", update, { capture: true })
      window.removeEventListener("blur", reset)
    }
  }, [variant, alternateSubmit])
  const closeMention = () => {
    setMentionOpen(false)
    picker.clear()
  }
  const currentMention = () => {
    const textarea = textareaRef.current
    if (!textarea) return
    if (!mention) return
    if (textarea.selectionStart !== textarea.selectionEnd) return
    const end = textarea.selectionStart
    const match = textarea.value.slice(0, end).match(/@(\S*)$/)
    if (!match) return
    return {
      query: match[1] ?? "",
      start: end - match[0].length,
      end,
    }
  }
  function selectMention(
    item:
      | {
          path: string
        }
      | undefined,
  ) {
    if (!item) return
    const textarea = textareaRef.current
    const query = currentMention()
    if (!textarea || !query) return
    const value = `${textarea.value.slice(0, query.start)}@${item.path} ${textarea.value.slice(query.end)}`
    const cursor = query.start + item.path.length + 2
    onInput(value)
    closeMention()
    requestAnimationFrame(() => {
      textarea.focus()
      textarea.setSelectionRange(cursor, cursor)
    })
  }
  const picker = useFilteredList<{
    path: string
  }>({
    items: async (query) => {
      if (!mention) return []
      if (!query.trim()) return []
      const paths = await mention.items(query)
      return paths.map((path) => ({
        path,
      }))
    },
    key: (item) => item.path,
    filterKeys: ["path"],
    skipFilter: () => true,
    onSelect: selectMention,
  })
  const syncMention = () => {
    const item = currentMention()
    if (!item) {
      closeMention()
      return
    }
    setMentionOpen(true)
    picker.onInput(item.query)
  }
  const selectActiveMention = () => {
    const items = picker.flat
    if (items.length === 0) return
    const active = picker.active
    selectMention(items.find((item) => item.path === active) ?? items[0])
  }
  const submit = (alternate = false) => {
    if (submitting) return
    const v = value.trim()
    if (!v && !allowEmpty) return
    if (alternate && alternateSubmit) {
      if (!alternateSubmit.disabled) alternateSubmit.onSubmit(v)
      return
    }
    onSubmit(v)
  }
  useEffect(() => {
    if (autofocus === false) return
    requestAnimationFrame(() => textareaRef.current?.focus())
  }, [])
  // A compact editor grows with its content where the browser cannot size the field itself.
  useEffect(() => {
    const textarea = textareaRef.current
    if (CSS.supports("field-sizing", "content") || variant !== "compact" || !textarea) return
    const resize = () => {
      // Reset before measuring so the field can shrink as well as grow.
      textarea.style.height = "0px"
      textarea.style.height = `${textarea.scrollHeight}px`
    }
    resize()
    let width = 0
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(([entry]) => {
            if (!entry || entry.contentRect.width === width) return
            width = entry.contentRect.width
            resize()
          })
    observer?.observe(textarea)
    return () => {
      observer?.disconnect()
      textarea.style.removeProperty("height")
    }
  }, [variant, value])
  return (
    <div
      {...rest}
      data-component="line-comment-v2"
      data-variant="editor"
      data-layout={variant ?? "default"}
      aria-busy={submitting || undefined}
      className={clsx(className)}
    >
      <div data-slot="line-comment-v2-shell">
        {variant === "compact" && selection && (
          <div data-slot="line-comment-v2-preview">{variant === "compact" && selection}</div>
        )}
        <div data-slot="line-comment-v2-input">
          <div data-slot="line-comment-v2-field">
            <textarea
              ref={textareaRef}
              data-slot="line-comment-v2-textarea"
              data-scrollable
              aria-label={label ?? i18n.t("ui.lineComment.submit")}
              dir="auto"
              rows={rows ?? (variant === "compact" ? 1 : 4)}
              placeholder={placeholder ?? i18n.t("ui.lineComment.contextPlaceholder")}
              value={value}
              readOnly={submitting}
              style={{
                unicodeBidi: "plaintext",
                textAlign: "start",
              }}
              onInput={(e) => {
                onInput(e.currentTarget.value)
                syncMention()
              }}
              onClick={() => syncMention()}
              onSelect={() => syncMention()}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.nativeEvent.isComposing || e.keyCode === 229) return
                if (mentionOpen && !submitting) {
                  if (e.key === "Escape") {
                    e.preventDefault()
                    closeMention()
                    return
                  }
                  if (e.key === "Tab") {
                    if (picker.flat.length === 0) return
                    e.preventDefault()
                    selectActiveMention()
                    return
                  }
                  const nav = e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "Enter"
                  const ctrlNav =
                    e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && (e.key === "n" || e.key === "p")
                  if ((nav || ctrlNav) && picker.flat.length > 0) {
                    picker.onKeyDown(e.nativeEvent)
                    e.preventDefault()
                    return
                  }
                }
                if (e.key === "Escape") {
                  e.preventDefault()
                  if (submitting) return
                  e.currentTarget.blur()
                  onCancel()
                  return
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  if (e.repeat) return
                  submit(modified(e))
                }
              }}
            />
            {!submitting && mentionOpen && picker.flat.length > 0 && (
              <div data-slot="line-comment-v2-mention-list">
                {picker.flat
                  .slice(0, 10)
                  .map((item) => {
                    const directory = item.path.endsWith("/") ? item.path : pathDirectory(item.path)
                    const name = item.path.endsWith("/") ? "" : pathFilename(item.path)
                    return (
                      <button
                        type="button"
                        data-slot="line-comment-v2-mention-item"
                        data-active={picker.active === item.path ? "" : undefined}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => picker.setActive(item.path)}
                        onClick={() => selectMention(item)}
                      >
                        <FileIcon
                          node={{
                            path: item.path,
                            type: "file",
                          }}
                          className="shrink-0 size-4"
                        />
                        <div data-slot="line-comment-v2-mention-path">
                          <span data-slot="line-comment-v2-mention-dir">{directory}</span>
                          {name && <span data-slot="line-comment-v2-mention-file">{name}</span>}
                        </div>
                      </button>
                    )
                  })}
              </div>
            )}
          </div>
          {variant === "compact" && (
            <Tooltip
              value={
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-1.5">
                    {compactLabel()}
                    <Keybind
                      keys={alternateActive() ? alternateSubmit!.keys : [compactCancel() ? "Esc" : "⏎"]}
                      variant="neutral"
                    />
                  </div>
                  {alternateSubmit && !alternateActive() && (
                    <div className="flex items-center gap-1.5">
                      {alternateSubmit!.label}
                      <Keybind keys={alternateSubmit!.keys} variant="neutral" />
                    </div>
                  )}
                </div>
              }
              placement="top"
            >
              <IconButton
                data-slot="line-comment-v2-submit"
                type="button"
                size="small"
                variant={alternateActive() || submitting ? "submit" : value.trim() ? "neutral" : "ghost-muted"}
                disabled={submitting || (alternateActive() && alternateSubmit?.disabled)}
                icon={
                  submitting ? (
                    <Loader />
                  ) : alternateActive() ? (
                    <Icon name="arrow-up" />
                  ) : compactCancel() ? (
                    <Icon name="close" />
                  ) : (
                    <span
                      aria-hidden="true"
                      data-slot="line-comment-v2-submit-icon"
                      style={{
                        mask: `url("${check}") center / contain no-repeat`,
                      }}
                    />
                  )
                }
                aria-label={compactLabel()}
                onPointerEnter={(event) => {
                  if (modified(event)) setAlternate(true)
                }}
                onClick={(event) => {
                  if (compactCancel() && !alternateActive()) return onCancel()
                  submit(alternateActive() || modified(event.nativeEvent))
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return
                  if (event.key === "Enter" && modified(event) && alternateSubmit) {
                    event.preventDefault()
                    event.stopPropagation()
                    if (!event.repeat) submit(true)
                    return
                  }
                  if (event.key !== "Escape") return
                  event.preventDefault()
                  event.stopPropagation()
                  if (!submitting) onCancel()
                }}
              />
            </Tooltip>
          )}
        </div>
        {variant !== "compact" && (
          <div data-slot="line-comment-v2-footer">
            {selection && <div data-slot="line-comment-v2-footer-meta">{selection}</div>}
            <div data-slot="line-comment-v2-footer-actions">
              <Button type="button" size="small" variant="ghost" onClick={() => onCancel()}>
                {cancelLabel ?? i18n.t("ui.lineComment.cancel")}
              </Button>
              <Button type="button" size="small" variant="contrast" disabled={!canSubmit()} onClick={() => submit()}>
                {submitLabel ?? i18n.t("ui.lineComment.submit")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
function modified(event: Pick<globalThis.KeyboardEvent, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">) {
  return (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey
}
