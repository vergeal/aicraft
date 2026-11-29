/** @jsxImportSource react */
import { clsx } from "clsx"
import * as ContextMenuPrimitive from "@radix-ui/react-context-menu"
import { ComponentProps } from "react"
/**
 * A context menu.
 *
 * Radix supplies the root, trigger, content, items and their checked/radio
 * indicators. The icon, label and description slots have no Radix part, so they
 * are plain elements here; the stylesheet targets those slots by name, and every
 * call site keeps the props it already passes.
 */
export interface ContextMenuIconProps extends ComponentProps<"div"> {}
export interface ContextMenuItemLabelProps extends ComponentProps<"span"> {}
export interface ContextMenuItemDescriptionProps extends ComponentProps<"span"> {}
export interface ContextMenuGroupLabelProps extends ComponentProps<"div"> {}
function ContextMenuRoot(props: ComponentProps<typeof ContextMenuPrimitive.Root>) {
  return <ContextMenuPrimitive.Root {...props} data-component="context-menu" />
}
function ContextMenuTrigger({ className, children, ...rest }: ComponentProps<typeof ContextMenuPrimitive.Trigger>) {
  return (
    <ContextMenuPrimitive.Trigger {...rest} data-slot="context-menu-trigger" className={clsx(className)}>
      {children}
    </ContextMenuPrimitive.Trigger>
  )
}
function ContextMenuIcon({ className, children, ...rest }: ContextMenuIconProps) {
  return (
    <div {...rest} data-slot="context-menu-icon" className={clsx(className)}>
      {children}
    </div>
  )
}
function ContextMenuPortal(props: ComponentProps<typeof ContextMenuPrimitive.Portal>) {
  return <ContextMenuPrimitive.Portal {...props} />
}
function ContextMenuContent({ className, children, ...rest }: ComponentProps<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Content {...rest} data-component="context-menu-content" className={clsx(className)}>
      {children}
    </ContextMenuPrimitive.Content>
  )
}
function ContextMenuArrow({ className, ...rest }: ComponentProps<typeof ContextMenuPrimitive.Arrow>) {
  return <ContextMenuPrimitive.Arrow {...rest} data-slot="context-menu-arrow" className={clsx(className)} />
}
function ContextMenuSeparator({ className, ...rest }: ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return <ContextMenuPrimitive.Separator {...rest} data-slot="context-menu-separator" className={clsx(className)} />
}
function ContextMenuGroup({ className, children, ...rest }: ComponentProps<typeof ContextMenuPrimitive.Group>) {
  return (
    <ContextMenuPrimitive.Group {...rest} data-slot="context-menu-group" className={clsx(className)}>
      {children}
    </ContextMenuPrimitive.Group>
  )
}
function ContextMenuGroupLabel({ className, children, ...rest }: ContextMenuGroupLabelProps) {
  return (
    <div {...rest} data-slot="context-menu-group-label" className={clsx(className)}>
      {children}
    </div>
  )
}
function ContextMenuItem({ className, children, ...rest }: ComponentProps<typeof ContextMenuPrimitive.Item>) {
  return (
    <ContextMenuPrimitive.Item {...rest} data-slot="context-menu-item" className={clsx(className)}>
      {children}
    </ContextMenuPrimitive.Item>
  )
}
function ContextMenuItemLabel({ className, children, ...rest }: ContextMenuItemLabelProps) {
  return (
    <span {...rest} data-slot="context-menu-item-label" className={clsx(className)}>
      {children}
    </span>
  )
}
function ContextMenuItemDescription({ className, children, ...rest }: ContextMenuItemDescriptionProps) {
  return (
    <span {...rest} data-slot="context-menu-item-description" className={clsx(className)}>
      {children}
    </span>
  )
}
function ContextMenuItemIndicator({
  className,
  children,
  ...rest
}: ComponentProps<typeof ContextMenuPrimitive.ItemIndicator>) {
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
function ContextMenuRadioGroup({ className, children, ...rest }: ComponentProps<typeof ContextMenuPrimitive.RadioGroup>) {
  return (
    <ContextMenuPrimitive.RadioGroup {...rest} data-slot="context-menu-radio-group" className={clsx(className)}>
      {children}
    </ContextMenuPrimitive.RadioGroup>
  )
}
function ContextMenuRadioItem({ className, children, ...rest }: ComponentProps<typeof ContextMenuPrimitive.RadioItem>) {
  return (
    <ContextMenuPrimitive.RadioItem {...rest} data-slot="context-menu-radio-item" className={clsx(className)}>
      {children}
    </ContextMenuPrimitive.RadioItem>
  )
}
function ContextMenuCheckboxItem({
  className,
  children,
  ...rest
}: ComponentProps<typeof ContextMenuPrimitive.CheckboxItem>) {
  return (
    <ContextMenuPrimitive.CheckboxItem {...rest} data-slot="context-menu-checkbox-item" className={clsx(className)}>
      {children}
    </ContextMenuPrimitive.CheckboxItem>
  )
}
function ContextMenuSub(props: ComponentProps<typeof ContextMenuPrimitive.Sub>) {
  return <ContextMenuPrimitive.Sub {...props} />
}
function ContextMenuSubTrigger({ className, children, ...rest }: ComponentProps<typeof ContextMenuPrimitive.SubTrigger>) {
  return (
    <ContextMenuPrimitive.SubTrigger {...rest} data-slot="context-menu-sub-trigger" className={clsx(className)}>
      {children}
    </ContextMenuPrimitive.SubTrigger>
  )
}
function ContextMenuSubContent({ className, children, ...rest }: ComponentProps<typeof ContextMenuPrimitive.SubContent>) {
  return (
    <ContextMenuPrimitive.SubContent {...rest} data-component="context-menu-sub-content" className={clsx(className)}>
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
