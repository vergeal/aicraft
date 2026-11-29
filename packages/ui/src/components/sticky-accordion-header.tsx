/** @jsxImportSource react */
import { clsx } from "clsx"
import { ParentProps } from "@aicraft/ui/react"
import { Accordion } from "../data-display/accordion/accordion"
export function StickyAccordionHeader(
  props: ParentProps<{
    class?: string
    classList?: Record<string, boolean | undefined>
  }>,
) {
  return (
    <Accordion.Header data-component="sticky-accordion-header" className={clsx(props.class, props.classList)}>
      {props.children}
    </Accordion.Header>
  )
}
