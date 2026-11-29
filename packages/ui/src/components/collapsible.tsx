/** @jsxImportSource react */
import { clsx } from "clsx"
import * as CollapsiblePrimitive from "@radix-ui/react-collapsible"
import { ComponentProps } from "react"
import { ParentProps } from "../react"
import { Icon } from "@aicraft/ui/icon"
export interface CollapsibleProps extends ParentProps<ComponentProps<typeof CollapsiblePrimitive.Root>> {
  class?: string
  classList?: Record<string, boolean | undefined>
  variant?: "normal" | "ghost"
}
function CollapsibleRoot({ className, classList, variant, ...others }: CollapsibleProps) {
  return (
    <CollapsiblePrimitive.Root
      data-component="collapsible"
      data-variant={variant || "normal"}
      className={clsx(className, classList)}
      {...others}
    />
  )
}
function CollapsibleTrigger({ className, ...props }: ComponentProps<typeof CollapsiblePrimitive.Trigger>) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" className={className} {...props} />
}
function CollapsibleContent({ className, ...props }: ComponentProps<typeof CollapsiblePrimitive.Content>) {
  return <CollapsiblePrimitive.Content data-slot="collapsible-content" className={className} {...props} />
}
function CollapsibleArrow(props?: ComponentProps<"div">) {
  return (
    <div data-slot="collapsible-arrow" {...(props || {})}>
      <span data-slot="collapsible-arrow-icon">
        <Icon name="fill-triangle-down" size="small" />
      </span>
    </div>
  )
}
export const Collapsible = Object.assign(CollapsibleRoot, {
  Arrow: CollapsibleArrow,
  Trigger: CollapsibleTrigger,
  Content: CollapsibleContent,
})
