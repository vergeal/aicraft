/** @jsxImportSource react */
import { clsx } from "clsx"
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import * as ContextMenu from "@radix-ui/react-context-menu"
import { ComponentProps, JSX, ReactNode, createContext, useContext, useRef } from "react"
import { useEventListener } from "../../react"
import { SelectionIndicator } from "../../components/selection-indicator"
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
const MenuAppearanceContext = createContext<{
  appearance: MenuAppearance
  pointerOpened: () => boolean
}>({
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
export interface MenuItemProps extends ComponentProps<typeof DropdownMenu.Item> {
  shortcut?: JSX.Element | string
  badge?: JSX.Element | string
}
function MenuItem({ className, children, shortcut, badge, ...rest }: MenuItemProps) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.Item
      {...rest}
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
}
function MenuCheckboxItem({ className, children, shortcut, badge, ...rest }: MenuCheckboxItemProps) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.CheckboxItem
      {...rest}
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
}
function MenuRadioItem({ className, children, shortcut, badge, ...rest }: MenuRadioItemProps) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.RadioItem
      {...rest}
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
export interface MenuSubProps extends ComponentProps<typeof DropdownMenu.Sub> {}
function MenuSub(props: MenuSubProps) {
  return <DropdownMenu.Sub {...props} />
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
export interface MenuProps extends ComponentProps<typeof DropdownMenu.Root> {
  appearance?: MenuAppearance
}
function MenuRoot({ appearance = "compact", children, onOpenChange, ...rest }: MenuProps) {
  const pointer = useRef(false)
  const pointerOpened = useRef(false)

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
export interface MenuContextProps extends ComponentProps<typeof ContextMenu.Root> {
  appearance?: MenuAppearance
}
function MenuContextRoot({ appearance = "compact", children, ...rest }: MenuContextProps) {
  return (
    <MenuAppearanceContext.Provider
      value={{
        appearance,
        pointerOpened: () => false,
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
  Trigger: ContextMenu.Trigger,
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
  Trigger: DropdownMenu.Trigger,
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
