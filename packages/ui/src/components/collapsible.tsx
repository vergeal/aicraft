/** @jsxImportSource react */
import { clsx } from "clsx"
import * as Collapsible from "@radix-ui/react-collapsible"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { Icon } from "@aicraft/ui/icon"
export interface CollapsibleProps extends ParentProps<CollapsibleRootProps> {
  class?: string
  classList?: ComponentProps<"div">["classList"]
  variant?: "normal" | "ghost"
}
function CollapsibleRoot({ className, classList, variant, ...others }: CollapsibleProps) {
  return (
    <Collapsible.Root
      data-component="collapsible"
      data-variant={variant || "normal"}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
      {...others}
    />
  )
}
function CollapsibleTrigger(props: ComponentProps<typeof Collapsible.Trigger>) {
  return <Collapsible.Trigger data-slot="collapsible-trigger" {...props} />
}
function CollapsibleContent(props: ComponentProps<typeof Collapsible.Content>) {
  return <Collapsible.Content data-slot="collapsible-content" {...props} />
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
