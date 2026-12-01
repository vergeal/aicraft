/** @jsxImportSource react */
import type { ComponentProps, ReactNode } from "react"
import "./tooltip.css"

/** Where the bubble sat relative to its trigger. Kept in the type so call sites still typecheck. */
export type TooltipPlacement =
  | "top"
  | "top-start"
  | "top-end"
  | "bottom"
  | "bottom-start"
  | "bottom-end"
  | "left"
  | "left-start"
  | "left-end"
  | "right"
  | "right-start"
  | "right-end"

export interface TooltipProps extends Omit<ComponentProps<"div">, "children" | "title"> {
  children?: ReactNode
  /** The hint that used to appear beside the trigger. Nothing renders it while tooltips are gone. */
  value: ReactNode
  appearance?: "standard" | "compact" | "large"
  contentClass?: string
  contentStyle?: ComponentProps<"div">["style"]
  placement?: TooltipPlacement
  gutter?: number
  inactive?: boolean
  disabled?: boolean
  forceOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  triggerTabIndex?: number
  ignoreSafeArea?: boolean
  /** How long the pointer had to rest before the bubble appeared. Unused while hints are off. */
  delayDuration?: number
}

/**
 * The hint layer, with nothing behind it.
 *
 * This used to wrap Radix's tooltip. Radix anchors a bubble by writing the trigger node into state and composes that ref
 * through two `asChild` slots, so a hint wrapped around another primitive's trigger put three ref writers on one node and
 * the anchor's state write landed inside the commit that had just measured it. React reported the cascade as
 * `Maximum update depth exceeded` from `composeRefs`, far below anything a call site could see.
 *
 * Hints are not part of this product: the window is used by the person who built it, and every control they see is one
 * they placed. So the component keeps its API — 60 call sites still name it — and renders the same wrapper element the
 * trigger used to live in, so the children stay exactly where the layout expects them, while no bubble, portal, anchor,
 * listener or state exists at all. Delete the call sites when they get in the way; until then this is a plain `div`.
 */
export function Tooltip({ children, value, className, triggerTabIndex, ...rest }: TooltipProps) {
  void value
  void rest
  return (
    <div
      tabIndex={triggerTabIndex}
      data-component="tooltip-v2-trigger"
      className={className}
    >
      {children}
    </div>
  )
}
