/** @jsxImportSource react */
import { clsx } from "clsx"
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import * as ContextMenu from "@radix-ui/react-context-menu"
import { ComponentProps, JSX, createContext, useContext } from "react"
import { Accessor, Component, ParentProps } from "@aicraft/ui/react"
import { SelectionIndicator } from "../../components/selection-indicator"
const MENU_ITEM_SELECTOR = '[data-component="menu-v2-item"][data-highlighted]'
const ChevronRight: Component = () => (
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
const CheckMark: Component = () => (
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
  appearance: Accessor<MenuAppearance>
  pointerOpened: () => boolean
}>({
  appearance: (): MenuAppearance => "compact",
  pointerOpened: () => false,
})
function useMenuContext() {
  const ctx = useContext(MenuAppearanceContext)
  if (!ctx) throw new Error("Menu components must be used inside Menu or Menu.Context")
  return ctx
}
function ItemBody(
  props: ParentProps<{
    shortcut?: JSX.Element | string
    badge?: JSX.Element | string
    trailing?: JSX.Element
  }>,
) {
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
function MenuItem({ className, classList, children, shortcut, badge, ...r }: ParentProps<MenuItemProps>) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.Item
      {...r}
      data-component="menu-v2-item"
      data-appearance={ctx.appearance()}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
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
function MenuCheckboxItem({
  className,
  classList,
  children,
  shortcut,
  badge,
  ...r
}: ParentProps<MenuCheckboxItemProps>) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.CheckboxItem
      {...r}
      data-component="menu-v2-item"
      data-appearance={ctx.appearance()}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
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
function MenuRadioItem({ className, classList, children, shortcut, badge, ...r }: ParentProps<MenuRadioItemProps>) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.RadioItem
      {...r}
      data-component="menu-v2-item"
      data-appearance={ctx.appearance()}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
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
export interface MenuSubProps extends ComponentProps<typeof DropdownMenu.Sub> {
  placement?:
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
}
function MenuSub(props: MenuSubProps) {
  return <DropdownMenu.Sub {...props} />
}
function MenuSubTrigger({ className, classList, children, shortcut, badge, ...r }: ParentProps<MenuSubTriggerProps>) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.SubTrigger
      {...r}
      data-component="menu-v2-item"
      data-appearance={ctx.appearance()}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      <ItemBody shortcut={shortcut} badge={badge} trailing={<ChevronRight />}>
        {children}
      </ItemBody>
    </DropdownMenu.SubTrigger>
  )
}
function MenuSubContent({ className, classList, children, ...r }: ComponentProps<typeof DropdownMenu.SubContent>) {
  const ctx = useMenuContext()
  let content: HTMLElement | undefined
  return (
    <DropdownMenu.SubContent
      {...r}
      ref={(element) => (content = element)}
      data-component="menu-v2-content"
      data-appearance={ctx.appearance()}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      <SelectionIndicator container={() => content} selector={MENU_ITEM_SELECTOR} attribute="data-highlighted" />
      {children}
    </DropdownMenu.SubContent>
  )
}
function MenuGroupLabel({ className, classList, ...r }: ComponentProps<typeof DropdownMenu.GroupLabel>) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.GroupLabel
      {...r}
      data-slot="menu-v2-group-label"
      data-appearance={ctx.appearance()}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    />
  )
}
function MenuSeparator({ className, classList, ...r }: ComponentProps<typeof DropdownMenu.Separator>) {
  const ctx = useMenuContext()
  return (
    <DropdownMenu.Separator
      {...r}
      data-slot="menu-v2-separator"
      data-appearance={ctx.appearance()}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    />
  )
}
function MenuContent({
  className,
  classList,
  onCloseAutoFocus,
  children,
  ...r
}: ComponentProps<typeof DropdownMenu.Content>) {
  const ctx = useMenuContext()
  let content: HTMLElement | undefined

  // A menu returns focus to its trigger when it closes. Closing with Escape counts as keyboard use, so Chromium would
  // ring a trigger the pointer opened; restore focus without the ring and keep it for keyboard opens.
  const onCloseAutoFocus = (event: Event) => {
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
      {...r}
      ref={(element) => (content = element)}
      onCloseAutoFocus={onCloseAutoFocus}
      data-component="menu-v2-content"
      data-appearance={ctx.appearance()}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      <SelectionIndicator container={() => content} selector={MENU_ITEM_SELECTOR} attribute="data-highlighted" />
      {children}
    </DropdownMenu.Content>
  )
}
export interface MenuProps extends ComponentProps<typeof DropdownMenu> {
  appearance?: MenuAppearance
}
function MenuRoot({ appearance = "compact", children, onOpenChange, ...rest }: MenuProps) {
  let pointer = false
  let pointerOpened = false

  // Capture runs before the trigger's own handlers, so the last input is what opened the menu.
  useEventListener(window, "pointerdown", () => (pointer = true), {
    capture: true,
  })
  useEventListener(window, "keydown", () => (pointer = false), {
    capture: true,
  })
  return (
    <MenuAppearanceContext.Provider
      value={{
        appearance,
        pointerOpened: () => pointerOpened,
      }}
    >
      <DropdownMenu
        {...rest}
        onOpenChange={(open) => {
          if (open) pointerOpened = pointer
          onOpenChange?.(open)
        }}
      >
        {children}
      </DropdownMenu>
    </MenuAppearanceContext.Provider>
  )
}
export interface MenuContextProps extends ComponentProps<typeof ContextMenu> {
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
      <ContextMenu {...rest}>{children}</ContextMenu>
    </MenuAppearanceContext.Provider>
  )
}
function MenuContextContent({ className, classList, children, ...r }: ComponentProps<typeof ContextMenu.Content>) {
  const ctx = useMenuContext()
  let content: HTMLElement | undefined
  return (
    <ContextMenu.Content
      {...r}
      ref={(element) => (content = element)}
      data-component="menu-v2-content"
      data-appearance={ctx.appearance()}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      <SelectionIndicator container={() => content} selector={MENU_ITEM_SELECTOR} attribute="data-highlighted" />
      {children}
    </ContextMenu.Content>
  )
}
const MenuContext = Object.assign(MenuContextRoot, {
  Trigger: ContextMenu.Trigger,
  Portal: ContextMenu.Portal,
  Content: MenuContextContent,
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
