/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import * as ContextMenu from "@radix-ui/react-context-menu"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
export interface ContextMenuProps extends ComponentProps<typeof ContextMenu.Root> {}
export interface ContextMenuTriggerProps extends ComponentProps<typeof ContextMenu.Trigger> {}
export interface ContextMenuIconProps extends ComponentProps<typeof ContextMenu.Item> {}
export interface ContextMenuPortalProps extends ComponentProps<typeof ContextMenu.Portal> {}
export interface ContextMenuContentProps extends ComponentProps<typeof ContextMenu.Content> {}
export interface ContextMenuArrowProps extends ComponentProps<typeof ContextMenu.Arrow> {}
export interface ContextMenuSeparatorProps extends ComponentProps<typeof ContextMenu.Separator> {}
export interface ContextMenuGroupProps extends ComponentProps<typeof ContextMenu.Group> {}
export interface ContextMenuGroupLabelProps extends ComponentProps<typeof ContextMenu.Label> {}
export interface ContextMenuItemProps extends ComponentProps<typeof ContextMenu.Item> {}
export interface ContextMenuItemLabelProps extends ComponentProps<typeof ContextMenu.ItemText> {}
export interface ContextMenuItemDescriptionProps extends ComponentProps<typeof ContextMenu.ItemDescription> {}
export interface ContextMenuItemIndicatorProps extends ComponentProps<typeof ContextMenu.ItemIndicator> {}
export interface ContextMenuRadioGroupProps extends ComponentProps<typeof ContextMenu.RadioGroup> {}
export interface ContextMenuRadioItemProps extends ComponentProps<typeof ContextMenu.RadioItem> {}
export interface ContextMenuCheckboxItemProps extends ComponentProps<typeof ContextMenu.CheckboxItem> {}
export interface ContextMenuSubProps extends ComponentProps<typeof ContextMenu.Sub> {}
export interface ContextMenuSubTriggerProps extends ComponentProps<typeof ContextMenu.SubTrigger> {}
export interface ContextMenuSubContentProps extends ComponentProps<typeof ContextMenu.SubContent> {}
function ContextMenuRoot(props: ContextMenuProps) {
  return <ContextMenu.Root {...props} data-component="context-menu" />
}
function ContextMenuTrigger({ className, classList, children, ...rest }: ParentProps<ContextMenuTriggerProps>) {
  return (
    <ContextMenu.Trigger
      {...rest}
      data-slot="context-menu-trigger"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.Trigger>
  )
}
function ContextMenuIcon({ className, classList, children, ...rest }: ParentProps<ContextMenuIconProps>) {
  return (
    <ContextMenu.Icon
      {...rest}
      data-slot="context-menu-icon"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.Icon>
  )
}
function ContextMenuPortal(props: ContextMenuPortalProps) {
  return createPortal(null, document.body)
}
function ContextMenuContent({ className, classList, children, ...rest }: ParentProps<ContextMenuContentProps>) {
  return (
    <ContextMenu.Content
      {...rest}
      data-component="context-menu-content"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.Content>
  )
}
function ContextMenuArrow({ className, classList, ...rest }: ContextMenuArrowProps) {
  return (
    <ContextMenu.Arrow
      {...rest}
      data-slot="context-menu-arrow"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    />
  )
}
function ContextMenuSeparator({ className, classList, ...rest }: ContextMenuSeparatorProps) {
  return (
    <ContextMenu.Separator
      {...rest}
      data-slot="context-menu-separator"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    />
  )
}
function ContextMenuGroup({ className, classList, children, ...rest }: ParentProps<ContextMenuGroupProps>) {
  return (
    <ContextMenu.Group
      {...rest}
      data-slot="context-menu-group"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.Group>
  )
}
function ContextMenuGroupLabel({ className, classList, children, ...rest }: ParentProps<ContextMenuGroupLabelProps>) {
  return (
    <ContextMenu.GroupLabel
      {...rest}
      data-slot="context-menu-group-label"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.GroupLabel>
  )
}
function ContextMenuItem({ className, classList, children, ...rest }: ParentProps<ContextMenuItemProps>) {
  return (
    <ContextMenu.Item
      {...rest}
      data-slot="context-menu-item"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.Item>
  )
}
function ContextMenuItemLabel({ className, classList, children, ...rest }: ParentProps<ContextMenuItemLabelProps>) {
  return (
    <ContextMenu.ItemText
      {...rest}
      data-slot="context-menu-item-label"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.ItemText>
  )
}
function ContextMenuItemDescription({
  className,
  classList,
  children,
  ...rest
}: ParentProps<ContextMenuItemDescriptionProps>) {
  return (
    <ContextMenu.ItemDescription
      {...rest}
      data-slot="context-menu-item-description"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.ItemDescription>
  )
}
function ContextMenuItemIndicator({
  className,
  classList,
  children,
  ...rest
}: ParentProps<ContextMenuItemIndicatorProps>) {
  return (
    <ContextMenu.ItemIndicator
      {...rest}
      data-slot="context-menu-item-indicator"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.ItemIndicator>
  )
}
function ContextMenuRadioGroup({ className, classList, children, ...rest }: ParentProps<ContextMenuRadioGroupProps>) {
  return (
    <ContextMenu.RadioGroup
      {...rest}
      data-slot="context-menu-radio-group"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.RadioGroup>
  )
}
function ContextMenuRadioItem({ className, classList, children, ...rest }: ParentProps<ContextMenuRadioItemProps>) {
  return (
    <ContextMenu.RadioItem
      {...rest}
      data-slot="context-menu-radio-item"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.RadioItem>
  )
}
function ContextMenuCheckboxItem({
  className,
  classList,
  children,
  ...rest
}: ParentProps<ContextMenuCheckboxItemProps>) {
  return (
    <ContextMenu.CheckboxItem
      {...rest}
      data-slot="context-menu-checkbox-item"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.CheckboxItem>
  )
}
function ContextMenuSub(props: ContextMenuSubProps) {
  return <ContextMenu.Sub {...props} />
}
function ContextMenuSubTrigger({ className, classList, children, ...rest }: ParentProps<ContextMenuSubTriggerProps>) {
  return (
    <ContextMenu.SubTrigger
      {...rest}
      data-slot="context-menu-sub-trigger"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.SubTrigger>
  )
}
function ContextMenuSubContent({ className, classList, children, ...rest }: ParentProps<ContextMenuSubContentProps>) {
  return (
    <ContextMenu.SubContent
      {...rest}
      data-component="context-menu-sub-content"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </ContextMenu.SubContent>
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
