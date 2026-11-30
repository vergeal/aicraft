/** @jsxImportSource react */
import { clsx } from "clsx"
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import * as ContextMenu from "@radix-ui/react-context-menu"
import { ComponentProps, ElementType, JSX, ReactNode, createContext, createElement, useContext, useRef } from "react"
import { useEventListener } from "../../react"
import { SelectionIndicator } from "../../components/selection-indicator"
import "./menu.css"
const MENU_ITEM_SELECTOR = '[data-component="menu-v2-item"][data-highlighted]'
const ChevronRight = () => (
  <svg
    data-slot="menu-v2-item-chevron"
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path d="M6 4L10 8L6 12V4Z" fill="currentColor" />
  </svg>
)
const CheckMark = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path
      d="M3.53564 8.17857L6.39279 11.75L12.4642 4.25"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)
export type MenuAppearance = "standard" | "compact"
/** Where the content sits relative to its trigger, in the vocabulary the call sites use. */
export type MenuPlacement =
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
/** The positioning props the call sites keep from the Kobalte API, translated onto Radix content below. */
interface MenuPositioning {
  placement?: MenuPlacement
  gutter?: number
  shift?: number
  overflowPadding?: number
  overlap?: boolean
}
/** Radix content props for the Kobalte-era positioning vocabulary the call sites still use. */
function positioningProps(positioning: MenuPositioning) {
  const [side, align] = positioning.placement?.split("-") ?? []
  return {
    // Radix already centers on the cross axis and anchors submenus itself, so an absent suffix stays unset
    // rather than being pinned to "center" — SubContent's type rejects that value outright.
    ...(side ? { side: side as "top" | "right" | "bottom" | "left" } : {}),
    ...(align ? { align: align as "start" | "end" } : {}),
    sideOffset: positioning.overlap ? 0 : positioning.gutter,
    alignOffset: positioning.shift,
    collisionPadding: positioning.overflowPadding,
  }
}
const MenuAppearanceContext = createContext<
  MenuPositioning & {
    appearance: MenuAppearance
    pointerOpened: () => boolean
  }
>({
  appearance: "compact",
  pointerOpened: () => false,
})
function useMenuContext() {
  return useContext(MenuAppearanceContext)
}
function ItemBody(props: {
  children?: ReactNode
  shortcut?: JSX.Element | string
  badge?: JSX.Element | string
  trailing?: JSX.Element
}) {
  return (
    <>
      <span data-slot="menu-v2-item-content">{props.children}</span>
      {props.shortcut && <span data-slot="menu-v2-item-shortcut">{props.shortcut}</span>}
      {props.badge && <span data-slot="menu-v2-item-badge">{props.badge}</span>}
      {props.trailing}
    </>
  )
}
/**
 * Kobalte's `closeOnSelect` has no Radix equivalent: a Radix item closes the menu unless the selection is prevented,
 * so the opt-out is expressed on the handler instead of as a separate prop.
 */
function keepMenuOpen(closeOnSelect: boolean | undefined, onSelect: ((event: Event) => void) | undefined) {
  if (closeOnSelect !== false) return onSelect
  return (event: Event) => {
    event.preventDefault()
    onSelect?.(event)
  }
}

export interface MenuItemProps extends ComponentProps<typeof DropdownMenu.Item> {
  shortcut?: JSX.Element | string
  badge?: JSX.Element | string
  closeOnSelect?: boolean
}
function MenuItem({ className, children, shortcut, badge, onSelect, closeOnSelect, ...rest }: MenuItemProps) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.Item
      {...rest}
      onSelect={keepMenuOpen(closeOnSelect, onSelect)}
      data-component="menu-v2-item"
      data-appearance={ctx.appearance}
      className={clsx(className)}
    >
      <ItemBody shortcut={shortcut} badge={badge}>
        {children}
      </ItemBody>
    </DropdownMenu.Item>
  )
}
export interface MenuCheckboxItemProps extends ComponentProps<typeof DropdownMenu.CheckboxItem> {
  shortcut?: JSX.Element | string
  badge?: JSX.Element | string
  closeOnSelect?: boolean
}
function MenuCheckboxItem({ className, children, shortcut, badge, onSelect, closeOnSelect, ...rest }: MenuCheckboxItemProps) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.CheckboxItem
      {...rest}
      onSelect={keepMenuOpen(closeOnSelect, onSelect)}
      data-component="menu-v2-item"
      data-appearance={ctx.appearance}
      className={clsx(className)}
    >
      <ItemBody
        shortcut={shortcut}
        badge={badge}
        trailing={
          <DropdownMenu.ItemIndicator data-slot="menu-v2-item-indicator" forceMount>
            <CheckMark />
          </DropdownMenu.ItemIndicator>
        }
      >
        {children}
      </ItemBody>
    </DropdownMenu.CheckboxItem>
  )
}
export interface MenuRadioItemProps extends ComponentProps<typeof DropdownMenu.RadioItem> {
  shortcut?: JSX.Element | string
  badge?: JSX.Element | string
  closeOnSelect?: boolean
}
function MenuRadioItem({ className, children, shortcut, badge, onSelect, closeOnSelect, ...rest }: MenuRadioItemProps) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.RadioItem
      {...rest}
      onSelect={keepMenuOpen(closeOnSelect, onSelect)}
      data-component="menu-v2-item"
      data-appearance={ctx.appearance}
      className={clsx(className)}
    >
      <ItemBody
        shortcut={shortcut}
        badge={badge}
        trailing={
          <DropdownMenu.ItemIndicator data-slot="menu-v2-item-indicator" forceMount>
            <CheckMark />
          </DropdownMenu.ItemIndicator>
        }
      >
        {children}
      </ItemBody>
    </DropdownMenu.RadioItem>
  )
}
export interface MenuSubTriggerProps extends ComponentProps<typeof DropdownMenu.SubTrigger> {
  shortcut?: JSX.Element | string
  badge?: JSX.Element | string
}
export interface MenuSubProps extends ComponentProps<typeof DropdownMenu.Sub>, MenuPositioning {}
function MenuSub({ placement, gutter, shift, overflowPadding, overlap, children, ...rest }: MenuSubProps) {
  const ctx = useMenuContext()
  const positioning = { placement, gutter, shift, overflowPadding, overlap }
  return (
    <MenuAppearanceContext.Provider value={{ ...ctx, ...positioning }}>
      <DropdownMenu.Sub {...rest}>{children}</DropdownMenu.Sub>
    </MenuAppearanceContext.Provider>
  )
}
function MenuSubTrigger({ className, children, shortcut, badge, ...rest }: MenuSubTriggerProps) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.SubTrigger
      {...rest}
      data-component="menu-v2-item"
      data-appearance={ctx.appearance}
      className={clsx(className)}
    >
      <ItemBody shortcut={shortcut} badge={badge} trailing={<ChevronRight />}>
        {children}
      </ItemBody>
    </DropdownMenu.SubTrigger>
  )
}
function MenuSubContent({ className, children, ...rest }: ComponentProps<typeof DropdownMenu.SubContent>) {
  const ctx = useMenuContext()
  const content = useRef<HTMLDivElement>(null)
  return (
    <DropdownMenu.SubContent
      {...rest}
      {...positioningProps(ctx)}
      ref={content}
      data-component="menu-v2-content"
      data-appearance={ctx.appearance}
      className={clsx(className)}
    >
      <SelectionIndicator container={() => content.current ?? undefined} selector={MENU_ITEM_SELECTOR} attribute="data-highlighted" />
      {children}
    </DropdownMenu.SubContent>
  )
}
function MenuGroupLabel({ className, ...rest }: ComponentProps<typeof DropdownMenu.Label>) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.Label
      {...rest}
      data-slot="menu-v2-group-label"
      data-appearance={ctx.appearance}
      className={clsx(className)}
    />
  )
}
function MenuSeparator({ className, ...rest }: ComponentProps<typeof DropdownMenu.Separator>) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.Separator
      {...rest}
      data-slot="menu-v2-separator"
      data-appearance={ctx.appearance}
      className={clsx(className)}
    />
  )
}
/** Kobalte-era trigger: `as` names the element or component the trigger renders itself as. */
export type MenuTriggerProps<T extends ElementType> = { as: T; children?: ReactNode } & ComponentProps<T>
export type MenuContextTriggerProps<T extends ElementType> = { as: T; children?: ReactNode } & ComponentProps<T>
export type NativeMenuTriggerProps = ComponentProps<typeof DropdownMenu.Trigger>
export type NativeMenuContextTriggerProps = ComponentProps<typeof ContextMenu.Trigger>
// Kobalte's `as` rendered the trigger itself as that component. Radix expresses the same thing by
// cloning its behaviour onto one child, so the mountable form is a single generic signature over
// `as`: inline handlers then read their event types off the element `as` names.
function MenuTrigger<T extends ElementType = typeof DropdownMenu.Trigger>(props: MenuTriggerProps<T> | NativeMenuTriggerProps) {
  const { as, children, ...rest } = props as { as?: ElementType; children?: ReactNode } & Record<string, unknown>
  if (!as) return <DropdownMenu.Trigger {...rest}>{children}</DropdownMenu.Trigger>
  return <DropdownMenu.Trigger asChild>{createElement(as, rest, children)}</DropdownMenu.Trigger>
}
function MenuContextTrigger<T extends ElementType = typeof ContextMenu.Trigger>(props: MenuContextTriggerProps<T> | NativeMenuContextTriggerProps) {
  const { as, children, ...rest } = props as { as?: ElementType; children?: ReactNode } & Record<string, unknown>
  if (!as) return <ContextMenu.Trigger {...rest}>{children}</ContextMenu.Trigger>
  return <ContextMenu.Trigger asChild>{createElement(as, rest, children)}</ContextMenu.Trigger>
}
function MenuContent({
  className,
  onCloseAutoFocus,
  children,
  ...rest
}: ComponentProps<typeof DropdownMenu.Content>) {
  const ctx = useMenuContext()
  const content = useRef<HTMLDivElement>(null)

  // A menu returns focus to its trigger when it closes. Closing with Escape counts as keyboard use, so Chromium would
  // ring a trigger the pointer opened; restore focus without the ring and keep it for keyboard opens.
  const closeAutoFocus = (event: Event) => {
    onCloseAutoFocus?.(event)
    if (event.defaultPrevented || !ctx.pointerOpened()) return
    event.preventDefault()
    const active = document.activeElement

    // An outside press already moved focus where it belongs.
    if (active && active !== document.body && !active.closest('[role="menu"]')) return
    const labelledby = event.target instanceof Element ? event.target.getAttribute("aria-labelledby") : null
    const trigger = labelledby ? document.getElementById(labelledby) : null
    trigger?.focus({
      preventScroll: true,
      focusVisible: false,
    })
  }
  return (
    <DropdownMenu.Content
      {...rest}
      {...positioningProps(ctx)}
      ref={content}
      onCloseAutoFocus={closeAutoFocus}
      data-component="menu-v2-content"
      data-appearance={ctx.appearance}
      className={clsx(className)}
    >
      <SelectionIndicator container={() => content.current ?? undefined} selector={MENU_ITEM_SELECTOR} attribute="data-highlighted" />
      {children}
    </DropdownMenu.Content>
  )
}
export interface MenuProps extends ComponentProps<typeof DropdownMenu.Root>, MenuPositioning {
  appearance?: MenuAppearance
}
function MenuRoot({ appearance = "compact", placement, gutter, shift, overflowPadding, overlap, children, onOpenChange, ...rest }: MenuProps) {
  const pointer = useRef(false)
  const pointerOpened = useRef(false)
  const positioning = { placement, gutter, shift, overflowPadding, overlap }

  // Capture runs before the trigger's own handlers, so the last input is what opened the menu.
  useEventListener(window, "pointerdown", () => (pointer.current = true), {
    capture: true,
  })
  useEventListener(window, "keydown", () => (pointer.current = false), {
    capture: true,
  })
  return (
    <MenuAppearanceContext.Provider
      value={{
        appearance,
        pointerOpened: () => pointerOpened.current,
        ...positioning,
      }}
    >
      <DropdownMenu.Root
        {...rest}
        onOpenChange={(open) => {
          if (open) pointerOpened.current = pointer.current
          onOpenChange?.(open)
        }}
      >
        {children}
      </DropdownMenu.Root>
    </MenuAppearanceContext.Provider>
  )
}
export interface MenuContextProps extends ComponentProps<typeof ContextMenu.Root>, MenuPositioning {
  appearance?: MenuAppearance
}
function MenuContextRoot({ appearance = "compact", placement, gutter, shift, overflowPadding, overlap, children, ...rest }: MenuContextProps) {
  return (
    <MenuAppearanceContext.Provider
      value={{
        appearance,
        pointerOpened: () => false,
        placement,
        gutter,
        shift,
        overflowPadding,
        overlap,
      }}
    >
      <ContextMenu.Root {...rest}>{children}</ContextMenu.Root>
    </MenuAppearanceContext.Provider>
  )
}
function MenuContextContent({ className, children, ...rest }: ComponentProps<typeof ContextMenu.Content>) {
  const ctx = useMenuContext()
  const content = useRef<HTMLDivElement>(null)
  return (
    <ContextMenu.Content
      {...rest}
      {...positioningProps(ctx)}
      ref={content}
      data-component="menu-v2-content"
      data-appearance={ctx.appearance}
      className={clsx(className)}
    >
      <SelectionIndicator container={() => content.current ?? undefined} selector={MENU_ITEM_SELECTOR} attribute="data-highlighted" />
      {children}
    </ContextMenu.Content>
  )
}
const MenuContext = Object.assign(MenuContextRoot, {
  Trigger: MenuContextTrigger,
  Portal: ContextMenu.Portal,
  Content: MenuContextContent,
  Item: ContextMenu.Item,
  CheckboxItem: ContextMenu.CheckboxItem,
  RadioGroup: ContextMenu.RadioGroup,
  RadioItem: ContextMenu.RadioItem,
  Group: ContextMenu.Group,
  GroupLabel: ContextMenu.Label,
  Separator: ContextMenu.Separator,
  Sub: ContextMenu.Sub,
  SubTrigger: ContextMenu.SubTrigger,
  SubContent: ContextMenu.SubContent,
})
export const Menu = Object.assign(MenuRoot, {
  Trigger: MenuTrigger,
  Portal: DropdownMenu.Portal,
  Content: MenuContent,
  Item: MenuItem,
  CheckboxItem: MenuCheckboxItem,
  RadioGroup: DropdownMenu.RadioGroup,
  RadioItem: MenuRadioItem,
  Group: DropdownMenu.Group,
  GroupLabel: MenuGroupLabel,
  Separator: MenuSeparator,
  Sub: MenuSub,
  SubTrigger: MenuSubTrigger,
  SubContent: MenuSubContent,
  Context: MenuContext,
})
