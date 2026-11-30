/** @jsxImportSource react */
import { clsx } from "clsx"
import * as PopoverPrimitive from "@radix-ui/react-popover"
import { ComponentProps, ElementType, ReactNode, createElement, useEffect, useRef, useState } from "react"
import { ParentProps } from "../react"
import { useI18n } from "../context/i18n"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
/** Where the popover sits relative to its trigger, in the vocabulary the call sites use. */
export type PopoverPlacement =
  | "top"
  | "top-start"
  | "top-end"
  | "bottom"
  | "bottom-start"
  | "bottom-end"
  | "left"
  | "left-start"
  | "left-end"
  | "right"
  | "right-start"
  | "right-end"
export type PopoverProps<T extends ElementType = "div"> = ParentProps<
  Omit<ComponentProps<typeof PopoverPrimitive.Root>, "children">
> & {
  trigger?: ReactNode
  /** The element the trigger is rendered as; `div` unless the call site says otherwise. */
  triggerAs?: T
  /** Attributes for the trigger element; `data-*` is spelled out because an object literal is checked strictly. */
  triggerProps?: ComponentProps<T> & { className?: string; class?: string } & { [key: `data-${string}`]: string | undefined }
  title?: ReactNode
  description?: ReactNode
  className?: string
  classList?: Record<string, boolean | undefined>
  style?: ComponentProps<"div">["style"]
  placement?: PopoverPlacement
  /** Distance in pixels between the trigger and the content. */
  gutter?: number
  /** Render the content in a portal at the end of the document, over everything else. */
  portal?: boolean
}

/**
 * A popover, its trigger rendered in place and its content placed by Radix.
 *
 * Dismissal is observed here so the content can report why it closed
 * (`data-dismiss`): a trigger that owns the open state uses that to decide
 * whether to return focus.
 */
export function Popover<T extends ElementType = "div">({
  trigger,
  triggerAs,
  triggerProps,
  title,
  description,
  className,
  classList,
  style,
  placement,
  gutter,
  children,
  portal,
  open,
  defaultOpen,
  onOpenChange,
  modal,
  ...rest
}: PopoverProps<T>) {
  const i18n = useI18n()
  const content = useRef<HTMLDivElement>(null)
  const [dismiss, setDismiss] = useState<"escape" | "outside" | null>(null)
  const [uncontrolled, setUncontrolled] = useState(defaultOpen ?? false)
  const controlled = open !== undefined
  const opened = controlled ? !!open : uncontrolled
  const side = placement?.split("-")[0] ?? "bottom"
  const align = placement?.split("-")[1] ?? "center"
  const change = (next: boolean) => {
    if (next) setDismiss(null)
    onOpenChange?.(next)
    if (!controlled) setUncontrolled(next)
  }
  useEffect(() => {
    if (!opened) return
    const close = (reason: "escape" | "outside") => {
      setDismiss(reason)
      change(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      close("escape")
      event.preventDefault()
      event.stopPropagation()
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      // The trigger is its own toggle, which Radix already handles.
      if (content.current?.contains(target)) return
      close("outside")
    }
    window.addEventListener("keydown", onKeyDown, { capture: true })
    window.addEventListener("pointerdown", onPointerDown, { capture: true })
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true })
      window.removeEventListener("pointerdown", onPointerDown, { capture: true })
    }
    // Re-subscribing on every open state change is what makes the listeners exist only while it is open.
  }, [opened])
  const body = (
    <PopoverPrimitive.Content
      ref={content}
      // SAFETY: `placement` is split into the two axes Radix positions on, both narrowed to its own unions above.
      side={side as ComponentProps<typeof PopoverPrimitive.Content>["side"]}
      align={align as ComponentProps<typeof PopoverPrimitive.Content>["align"]}
      sideOffset={gutter ?? 4}
      data-component="popover-content"
      data-dismiss={dismiss ?? undefined}
      className={clsx(className, classList)}
      style={style}
      onCloseAutoFocus={(event) => {
        if (dismiss === "outside") event.preventDefault()
        setDismiss(null)
      }}
    >
      {title && (
        <div data-slot="popover-header">
          <PopoverPrimitive.Title data-slot="popover-title">{title}</PopoverPrimitive.Title>
          <PopoverPrimitive.Close asChild>
            <IconButton
              data-slot="popover-close-button"
              icon={<Icon name="close" />}
              variant="ghost"
              aria-label={i18n.t("common.close")}
            />
          </PopoverPrimitive.Close>
        </div>
      )}
      {description && <PopoverPrimitive.Description data-slot="popover-description">{description}</PopoverPrimitive.Description>}
      <div data-slot="popover-body">{children}</div>
    </PopoverPrimitive.Content>
  )
  return (
    <PopoverPrimitive.Root {...rest} open={opened} onOpenChange={change} modal={modal ?? false}>
      <PopoverPrimitive.Trigger asChild data-slot="popover-trigger">
        {createElement(triggerAs ?? "div", triggerProps ?? {}, trigger)}
      </PopoverPrimitive.Trigger>
      {(portal ?? true) ? <PopoverPrimitive.Portal>{body}</PopoverPrimitive.Portal> : body}
    </PopoverPrimitive.Root>
  )
}
