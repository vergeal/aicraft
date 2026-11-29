/** @jsxImportSource react */
import { clsx } from "clsx"
import * as HoverCardPrimitive from "@radix-ui/react-hover-card"
import { ComponentProps, type ReactNode } from "react"
import { ParentProps } from "../react"
export interface HoverCardProps extends ParentProps<Omit<ComponentProps<typeof HoverCardPrimitive.Root>, "children">> {
  trigger: ReactNode
  mount?: HTMLElement
  className?: string
  classList?: Record<string, boolean | undefined>
}
export function HoverCard({ trigger, mount, children, className, classList, ...rest }: HoverCardProps) {
  return (
    <HoverCardPrimitive.Root {...rest}>
      <HoverCardPrimitive.Trigger asChild data-slot="hover-card-trigger" tabIndex={-1}>
        <div>{trigger}</div>
      </HoverCardPrimitive.Trigger>
      <HoverCardPrimitive.Portal container={mount}>
        <HoverCardPrimitive.Content data-component="hover-card-content" className={clsx(className, classList)}>
          <div data-slot="hover-card-body">{children}</div>
        </HoverCardPrimitive.Content>
      </HoverCardPrimitive.Portal>
    </HoverCardPrimitive.Root>
  )
}
