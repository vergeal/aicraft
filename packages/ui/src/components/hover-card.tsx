/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import * as HoverCardPrimitive from "@radix-ui/react-hover-card"
import { ComponentProps, type ReactNode } from "react"
import { ParentProps } from "@aicraft/ui/react"
export interface HoverCardProps extends ParentProps, Omit<ComponentProps<typeof HoverCardPrimitive.Root>, "children"> {
  trigger: ReactNode
  mount?: HTMLElement
  class?: ComponentProps<"div">["class"]
  classList?: ComponentProps<"div">["classList"]
}
export function HoverCard({ trigger, mount, className, children, ...rest }: HoverCardProps) {
  return (
    <HoverCardPrimitive.Root gutter={4} {...rest}>
      <HoverCardPrimitive.Trigger as="div" data-slot="hover-card-trigger" tabIndex={-1}>
        {trigger}
      </HoverCardPrimitive.Trigger>
      {createPortal(
        <HoverCardPrimitive.Content
          data-component="hover-card-content"
          className={clsx(className)}
        >
          <div data-slot="hover-card-body">{children}</div>
        </HoverCardPrimitive.Content>,
        mount,
      )}
    </HoverCardPrimitive.Root>
  )
}
