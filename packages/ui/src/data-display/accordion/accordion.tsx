/** @jsxImportSource react */
import { clsx } from "clsx"
import * as AccordionPrimitive from "@radix-ui/react-accordion"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
export interface AccordionProps extends Omit<ComponentProps<typeof Root>, "value"> {
  /** Controlled expanded items. Kobalte reads this iterable into its own selection; it never mutates this array. */
  value?: readonly string[]
}
export interface AccordionItemProps extends ComponentProps<typeof Item> {}
export interface AccordionHeaderProps extends ComponentProps<typeof Header> {}
export interface AccordionTriggerProps extends ComponentProps<typeof Trigger> {}
export interface AccordionContentProps extends ComponentProps<typeof Content> {}
function AccordionRoot({ className, value, ...rest }: AccordionProps) {
  // SAFETY: Kobalte's createMultipleSelectionState copies selectedKeys into a Selection before changing it.
  return (
    <AccordionPrimitive.Root
      {...rest}
      value={value as string[] | undefined}
      data-component="accordion"
      className={clsx(className)}
    />
  )
}
function AccordionItem({ className, ...rest }: AccordionItemProps) {
  return (
    <AccordionPrimitive.Item
      {...rest}
      data-slot="accordion-item"
      className={clsx(className)}
    />
  )
}
function AccordionHeader({ className, children, ...rest }: ParentProps<AccordionHeaderProps>) {
  return (
    <AccordionPrimitive.Header
      {...rest}
      data-slot="accordion-header"
      className={clsx(className)}
    >
      {children}
    </AccordionPrimitive.Header>
  )
}
function AccordionTrigger({ className, children, ...rest }: ParentProps<AccordionTriggerProps>) {
  return (
    <AccordionPrimitive.Trigger
      {...rest}
      data-slot="accordion-trigger"
      className={clsx(className)}
    >
      {children}
    </AccordionPrimitive.Trigger>
  )
}
function AccordionContent({ className, children, ...rest }: ParentProps<AccordionContentProps>) {
  return (
    <AccordionPrimitive.Content
      {...rest}
      data-slot="accordion-content"
      className={clsx(className)}
    >
      {children}
    </AccordionPrimitive.Content>
  )
}
export const Accordion = Object.assign(AccordionRoot, {
  Item: AccordionItem,
  Header: AccordionHeader,
  Trigger: AccordionTrigger,
  Content: AccordionContent,
})
