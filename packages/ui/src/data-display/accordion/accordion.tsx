/** @jsxImportSource react */
import { clsx } from "clsx"
import * as AccordionPrimitive from "@radix-ui/react-accordion"
import { ComponentProps } from "react"
import { ParentProps } from "../../react"
/**
 * The props the accordion has always taken: one `value` list whichever
 * selection mode is on, `onChange` in place of Radix's two differently-typed
 * `onValueChange`s, and `multiple`/`collapsible` in place of Radix's
 * `type`/`collapsible` pair. The stylesheet and every call site stay unchanged.
 */
export interface AccordionProps extends Omit<ComponentProps<"div">, "onChange" | "defaultValue" | "value" | "dir"> {
  dir?: "ltr" | "rtl"
  /** Controlled expanded items. The accordion never mutates this array. */
  value?: readonly string[]
  /** Initial expanded items when uncontrolled. */
  defaultValue?: readonly string[]
  onChange?: (value: string[]) => void
  /** Whether more than one item may be open at once. */
  multiple?: boolean
  /** Whether the open item closes again when its own trigger is pressed. */
  collapsible?: boolean
  disabled?: boolean
  orientation?: "horizontal" | "vertical"
}
export interface AccordionItemProps extends ComponentProps<typeof AccordionPrimitive.Item> {}
export interface AccordionHeaderProps extends ComponentProps<typeof AccordionPrimitive.Header> {}
export interface AccordionTriggerProps extends ComponentProps<typeof AccordionPrimitive.Trigger> {}
export interface AccordionContentProps extends ComponentProps<typeof AccordionPrimitive.Content> {}

function AccordionRoot({
  multiple,
  collapsible,
  value,
  defaultValue,
  onChange,
  className,
  ...rest
}: AccordionProps) {
  const common = {
    ...rest,
    "data-component": "accordion",
    className: clsx(className),
  }
  if (multiple)
    return (
      <AccordionPrimitive.Root
        {...common}
        type="multiple"
        value={value ? [...value] : undefined}
        defaultValue={defaultValue ? [...defaultValue] : undefined}
        onValueChange={(next) => onChange?.(next)}
      />
    )
  return (
    <AccordionPrimitive.Root
      {...common}
      type="single"
      collapsible={collapsible}
      value={value ? (value[0] ?? "") : undefined}
      defaultValue={defaultValue?.[0]}
      onValueChange={(next) => onChange?.(next ? [next] : [])}
    />
  )
}
function AccordionItem({ className, ...rest }: ParentProps<AccordionItemProps>) {
  return <AccordionPrimitive.Item {...rest} data-slot="accordion-item" className={clsx(className)} />
}
function AccordionHeader({ className, ...rest }: ParentProps<AccordionHeaderProps>) {
  return <AccordionPrimitive.Header {...rest} data-slot="accordion-header" className={clsx(className)} />
}
function AccordionTrigger({ className, ...rest }: ParentProps<AccordionTriggerProps>) {
  return <AccordionPrimitive.Trigger {...rest} data-slot="accordion-trigger" className={clsx(className)} />
}
function AccordionContent({ className, ...rest }: ParentProps<AccordionContentProps>) {
  return <AccordionPrimitive.Content {...rest} data-slot="accordion-content" className={clsx(className)} />
}
export const Accordion = Object.assign(AccordionRoot, {
  Item: AccordionItem,
  Header: AccordionHeader,
  Trigger: AccordionTrigger,
  Content: AccordionContent,
})
