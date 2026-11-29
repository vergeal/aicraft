/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import * as HoverCard from "@radix-ui/react-hover-card"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
export interface HoverCardProps extends ParentProps, Omit<ComponentProps<typeof HoverCard.Root>, "children"> {
  trigger: JSXElement
  mount?: HTMLElement
  class?: ComponentProps<"div">["class"]
  classList?: ComponentProps<"div">["classList"]
}
export function HoverCard({ trigger, mount, className, classList, children, ...rest }: HoverCardProps) {
  return (
    <HoverCard.Root gutter={4} {...rest}>
      <HoverCard.Trigger as="div" data-slot="hover-card-trigger" tabIndex={-1}>
        {trigger}
      </HoverCard.Trigger>
      {createPortal(
        <HoverCard.Content
          data-component="hover-card-content"
          className={clsx({
            ...classList,
            [className ?? ""]: !!className,
          })}
        >
          <div data-slot="hover-card-body">{children}</div>
        </HoverCard.Content>,
        mount,
      )}
    </HoverCard.Root>
  )
}
