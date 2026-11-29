/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, useEffect, useRef } from "react"
import "./textarea.css"
/** Leaves room for roughly a dozen lines before the field starts scrolling instead of growing. */
const DEFAULT_AUTO_RESIZE_MAX = 320
export interface TextareaProps extends ComponentProps<"textarea"> {
  /** Error styling for the field and value text. */
  invalid?: boolean
  surface?: "base" | "layer-1"
  /** Grow the field to fit its content up to `autoResizeMax` pixels, then scroll. */
  autoResize?: boolean
  /** Pixel ceiling for `autoResize`. Defaults to 320. */
  autoResizeMax?: number
}
export function Textarea({
  className,
  invalid,
  disabled,
  rows,
  surface,
  autoResize,
  autoResizeMax,
  value,
  ...textareaProps
}: TextareaProps) {
  const element = useRef<HTMLTextAreaElement>(null)
  const frame = useRef<number | undefined>(undefined)
  const measuredWidth = useRef(0)

  // A hidden textarea reports zero height, so only measure while it has layout.
  const resize = () => {
    const field = element.current
    if (!autoResize || !field) return
    const max = autoResizeMax ?? DEFAULT_AUTO_RESIZE_MAX
    field.style.height = "auto"
    if (field.scrollHeight === 0) return
    field.style.height = `${Math.min(field.scrollHeight, max)}px`
    field.style.overflowY = field.scrollHeight > max ? "auto" : "hidden"
  }

  // A fresh field can report no height until it has layout or until its font loads, so measure again on the next frame
  // instead of keeping the `rows` height.
  const schedule = () => {
    if (frame.current !== undefined) return
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined
      resize()
    })
  }

  // Follow controlled value changes as well as typing, so a saved prompt keeps the right height.
  useEffect(() => {
    resize()
  }, [value, autoResize, autoResizeMax])

  useEffect(() => {
    schedule()
    void document.fonts?.ready.then(schedule)
    return () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    }
  }, [])

  useEffect(() => {
    const field = element.current
    if (!("ResizeObserver" in globalThis) || !field) return
    // Only a width change reflows the text. Our own height writes fire this observer too, and measuring on those would
    // feed the height back into itself.
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0
      if (width === measuredWidth.current) return
      measuredWidth.current = width
      resize()
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [autoResize, autoResizeMax])

  return (
    <div
      data-component="textarea-v2"
      data-surface={surface ?? "base"}
      data-disabled={disabled ? "" : undefined}
      data-invalid={invalid ? "" : undefined}
      data-auto-resize={autoResize ? "" : undefined}
      className={clsx(className)}
      onInput={resize}
    >
      <textarea
        {...textareaProps}
        ref={element}
        value={value}
        rows={rows ?? 3}
        disabled={disabled}
        aria-invalid={invalid ? true : undefined}
        data-slot="textarea-v2-textarea"
      />
    </div>
  )
}
