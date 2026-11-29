/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import * as ContextMenuPrimitive from "@radix-ui/react-context-menu"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
export interface ContextMenuProps extends ComponentProps<typeof ContextMenuPrimitive.Root> {}
export interface ContextMenuTriggerProps extends ComponentProps<typeof ContextMenuPrimitive.Trigger> {}
export interface ContextMenuIconProps extends ComponentProps<typeof ContextMenuPrimitive.Item> {}
export interface ContextMenuPortalProps extends ComponentProps<typeof ContextMenuPrimitive.Portal> {}
export interface ContextMenuContentProps extends ComponentProps<typeof ContextMenuPrimitive.Content> {}
export interface ContextMenuArrowProps extends ComponentProps<typeof ContextMenuPrimitive.Arrow> {}
export interface ContextMenuSeparatorProps extends ComponentProps<typeof ContextMenuPrimitive.Separator> {}
export interface ContextMenuGroupProps extends ComponentProps<typeof ContextMenuPrimitive.Group> {}
export interface ContextMenuGroupLabelProps extends ComponentProps<typeof ContextMenuPrimitive.Label> {}
export interface ContextMenuItemProps extends ComponentProps<typeof ContextMenuPrimitive.Item> {}
export interface ContextMenuItemLabelProps extends ComponentProps<typeof ContextMenuPrimitive.ItemText> {}
export interface ContextMenuItemDescriptionProps extends ComponentProps<typeof ContextMenuPrimitive.ItemDescription> {}
export interface ContextMenuItemIndicatorProps extends ComponentProps<typeof ContextMenuPrimitive.ItemIndicator> {}
export interface ContextMenuRadioGroupProps extends ComponentProps<typeof ContextMenuPrimitive.RadioGroup> {}
export interface ContextMenuRadioItemProps extends ComponentProps<typeof ContextMenuPrimitive.RadioItem> {}
export interface ContextMenuCheckboxItemProps extends ComponentProps<typeof ContextMenuPrimitive.CheckboxItem> {}
export interface ContextMenuSubProps extends ComponentProps<typeof ContextMenuPrimitive.Sub> {}
export interface ContextMenuSubTriggerProps extends ComponentProps<typeof ContextMenuPrimitive.SubTrigger> {}
export interface ContextMenuSubContentProps extends ComponentProps<typeof ContextMenuPrimitive.SubContent> {}
function ContextMenuRoot(props: ContextMenuProps) {
  return <ContextMenuPrimitive.Root {...props} data-component="context-menu" />
}
function ContextMenuTrigger({ className, children, ...rest }: ParentProps<ContextMenuTriggerProps>) {
  return (
    <ContextMenuPrimitive.Trigger
      {...rest}
      data-slot="context-menu-trigger"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.Trigger>
  )
}
function ContextMenuIcon({ className, children, ...rest }: ParentProps<ContextMenuIconProps>) {
  return (
    <ContextMenuPrimitive.Icon
      {...rest}
      data-slot="context-menu-icon"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.Icon>
  )
}
function ContextMenuPortal(props: ContextMenuPortalProps) {
  return createPortal(null, document.body)
}
function ContextMenuContent({ className, children, ...rest }: ParentProps<ContextMenuContentProps>) {
  return (
    <ContextMenuPrimitive.Content
      {...rest}
      data-component="context-menu-content"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.Content>
  )
}
function ContextMenuArrow({ className, ...rest }: ContextMenuArrowProps) {
  return (
    <ContextMenuPrimitive.Arrow
      {...rest}
      data-slot="context-menu-arrow"
      className={clsx(className)}
    />
  )
}
function ContextMenuSeparator({ className, ...rest }: ContextMenuSeparatorProps) {
  return (
    <ContextMenuPrimitive.Separator
      {...rest}
      data-slot="context-menu-separator"
      className={clsx(className)}
    />
  )
}
function ContextMenuGroup({ className, children, ...rest }: ParentProps<ContextMenuGroupProps>) {
  return (
    <ContextMenuPrimitive.Group
      {...rest}
      data-slot="context-menu-group"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.Group>
  )
}
function ContextMenuGroupLabel({ className, children, ...rest }: ParentProps<ContextMenuGroupLabelProps>) {
  return (
    <ContextMenuPrimitive.GroupLabel
      {...rest}
      data-slot="context-menu-group-label"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.GroupLabel>
  )
}
function ContextMenuItem({ className, children, ...rest }: ParentProps<ContextMenuItemProps>) {
  return (
    <ContextMenuPrimitive.Item
      {...rest}
      data-slot="context-menu-item"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.Item>
  )
}
function ContextMenuItemLabel({ className, children, ...rest }: ParentProps<ContextMenuItemLabelProps>) {
  return (
    <ContextMenuPrimitive.ItemText
      {...rest}
      data-slot="context-menu-item-label"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.ItemText>
  )
}
function ContextMenuItemDescription({
  className,
  children,
  ...rest
}: ParentProps<ContextMenuItemDescriptionProps>) {
  return (
    <ContextMenuPrimitive.ItemDescription
      {...rest}
      data-slot="context-menu-item-description"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.ItemDescription>
  )
}
function ContextMenuItemIndicator({
  className,
  children,
  ...rest
}: ParentProps<ContextMenuItemIndicatorProps>) {
  return (
    <ContextMenuPrimitive.ItemIndicator
      {...rest}
      data-slot="context-menu-item-indicator"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.ItemIndicator>
  )
}
function ContextMenuRadioGroup({ className, children, ...rest }: ParentProps<ContextMenuRadioGroupProps>) {
  return (
    <ContextMenuPrimitive.RadioGroup
      {...rest}
      data-slot="context-menu-radio-group"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.RadioGroup>
  )
}
function ContextMenuRadioItem({ className, children, ...rest }: ParentProps<ContextMenuRadioItemProps>) {
  return (
    <ContextMenuPrimitive.RadioItem
      {...rest}
      data-slot="context-menu-radio-item"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.RadioItem>
  )
}
function ContextMenuCheckboxItem({
  className,
  children,
  ...rest
}: ParentProps<ContextMenuCheckboxItemProps>) {
  return (
    <ContextMenuPrimitive.CheckboxItem
      {...rest}
      data-slot="context-menu-checkbox-item"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.CheckboxItem>
  )
}
function ContextMenuSub(props: ContextMenuSubProps) {
  return <ContextMenuPrimitive.Sub {...props} />
}
function ContextMenuSubTrigger({ className, children, ...rest }: ParentProps<ContextMenuSubTriggerProps>) {
  return (
    <ContextMenuPrimitive.SubTrigger
      {...rest}
      data-slot="context-menu-sub-trigger"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.SubTrigger>
  )
}
function ContextMenuSubContent({ className, children, ...rest }: ParentProps<ContextMenuSubContentProps>) {
  return (
    <ContextMenuPrimitive.SubContent
      {...rest}
      data-component="context-menu-sub-content"
      className={clsx(className)}
    >
      {children}
    </ContextMenuPrimitive.SubContent>
  )
}
export const ContextMenu = Object.assign(ContextMenuRoot, {
  Trigger: ContextMenuTrigger,
  Icon: ContextMenuIcon,
  Portal: ContextMenuPortal,
  Content: ContextMenuContent,
  Arrow: ContextMenuArrow,
  Separator: ContextMenuSeparator,
  Group: ContextMenuGroup,
  GroupLabel: ContextMenuGroupLabel,
  Item: ContextMenuItem,
  ItemLabel: ContextMenuItemLabel,
  ItemDescription: ContextMenuItemDescription,
  ItemIndicator: ContextMenuItemIndicator,
  RadioGroup: ContextMenuRadioGroup,
  RadioItem: ContextMenuRadioItem,
  CheckboxItem: ContextMenuCheckboxItem,
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent,
})
