/** @jsxImportSource react */
import { clsx } from "clsx"
import * as Accordion from "@radix-ui/react-accordion"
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
function AccordionRoot({ className, classList, value, ...rest }: AccordionProps) {
  // SAFETY: Kobalte's createMultipleSelectionState copies selectedKeys into a Selection before changing it.
  return (
    <Accordion.Root
      {...rest}
      value={value as string[] | undefined}
      data-component="accordion"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    />
  )
}
function AccordionItem({ className, classList, ...rest }: AccordionItemProps) {
  return (
    <Accordion.Item
      {...rest}
      data-slot="accordion-item"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    />
  )
}
function AccordionHeader({ className, classList, children, ...rest }: ParentProps<AccordionHeaderProps>) {
  return (
    <Accordion.Header
      {...rest}
      data-slot="accordion-header"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </Accordion.Header>
  )
}
function AccordionTrigger({ className, classList, children, ...rest }: ParentProps<AccordionTriggerProps>) {
  return (
    <Accordion.Trigger
      {...rest}
      data-slot="accordion-trigger"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </Accordion.Trigger>
  )
}
function AccordionContent({ className, classList, children, ...rest }: ParentProps<AccordionContentProps>) {
  return (
    <Accordion.Content
      {...rest}
      data-slot="accordion-content"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </Accordion.Content>
  )
}
export const Accordion = Object.assign(AccordionRoot, {
  Item: AccordionItem,
  Header: AccordionHeader,
  Trigger: AccordionTrigger,
  Content: AccordionContent,
})
