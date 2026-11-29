/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import * as PopoverPrimitive from "@radix-ui/react-popover"
import { ComponentProps, useEffect, type ReactNode } from "react"
import { ParentProps, useEventListener } from "@aicraft/ui/react"
import { createStore, mutate, snapshot } from "@aicraft/ui/state"
import { useI18n } from "../context/i18n"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
export interface PopoverProps
  extends ParentProps,
    Omit<ComponentProps<typeof PopoverPrimitive.Root>, "children"> {
  trigger?: ReactNode
  triggerAs?: T
  triggerProps?: ComponentProps<T>
  title?: ReactNode
  description?: ReactNode
  class?: ComponentProps<"div">["class"]
  classList?: ComponentProps<"div">["classList"]
  style?: ComponentProps<"div">["style"]
  portal?: boolean
}
export function Popover<T extends ValidComponent = "div">({
  trigger,
  triggerAs,
  triggerProps,
  title,
  description,
  className,
  style,
  children,
  portal,
  open,
  defaultOpen,
  onOpenChange,
  modal,
  ...rest
}: PopoverProps<T>) {
  const i18n = useI18n()
  const store = createStore({
    contentRef: undefined as HTMLElement | undefined,
    triggerRef: undefined as HTMLElement | undefined,
    dismiss: null as "escape" | "outside" | null,
    uncontrolledOpen: defaultOpen ?? false,
  })
  const controlled = () => open !== undefined
  const opened = () => {
    if (controlled()) return open ?? false
    return snapshot(store).uncontrolledOpen
  }
  const onOpenChange = (next: boolean) => {
    if (next) mutate(store, (d) => { d.dismiss = null })
    if (onOpenChange) onOpenChange(next)
    if (controlled()) return
    mutate(store, (d) => { d.uncontrolledOpen = next })
  }
  useEffect(() => {
    if (!opened()) return
    const inside = (node: Node | null | undefined) => {
      if (!node) return false
      const content = snapshot(store).contentRef
      if (content && content.contains(node)) return true
      const trigger = snapshot(store).triggerRef
      if (trigger && trigger.contains(node)) return true
      return false
    }
    const close = (reason: "escape" | "outside") => {
      mutate(store, (d) => { d.dismiss = reason })
      onOpenChange(false)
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
      if (inside(target)) return
      close("outside")
    }
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (inside(target)) return
      close("outside")
    }
    useEventListener(window, "keydown", onKeyDown, {
      capture: true,
    })
    useEventListener(window, "pointerdown", onPointerDown, {
      capture: true,
    })
    useEventListener(window, "focusin", onFocusIn, {
      capture: true,
    })
  }, [])
  const content = () => (
    <PopoverPrimitive.Content
      ref={(el: HTMLElement | undefined) => setState("contentRef", el)}
      data-component="popover-content"
      className={clsx(className)}
      style={style}
      onCloseAutoFocus={(event: Event) => {
        if (snapshot(store).dismiss === "outside") event.preventDefault()
        mutate(store, (d) => { d.dismiss = null })
      }}
    >
      {/* <PopoverPrimitive.Arrow data-slot="popover-arrow" /> */}
      {title && (
        <div data-slot="popover-header">
          <PopoverPrimitive.Title data-slot="popover-title">{title}</PopoverPrimitive.Title>
          <PopoverPrimitive.CloseButton
            data-slot="popover-close-button"
            as={IconButton}
            icon={<Icon name="close" />}
            variant="ghost"
            aria-label={i18n.t("ui.common.close")}
          />
        </div>
      )}
      {description && <PopoverPrimitive.Description data-slot="popover-description">{description}</PopoverPrimitive.Description>}
      <div data-slot="popover-body">{children}</div>
    </PopoverPrimitive.Content>
  )
  return (
    <PopoverPrimitive.Root gutter={4} {...rest} open={opened()} onOpenChange={onOpenChange} modal={modal ?? false}>
      <PopoverPrimitive.Trigger
        ref={(el: HTMLElement) => setState("triggerRef", el)}
        as={triggerAs ?? "div"}
        data-slot="popover-trigger"
        {...(triggerProps as any)}
      >
        {trigger}
      </PopoverPrimitive.Trigger>
      {(portal ?? true) ? createPortal(content(), document.body) : content()}
    </PopoverPrimitive.Root>
  )
}
