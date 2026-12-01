/** @jsxImportSource react */
import * as TooltipPrimitive from "@radix-ui/react-tooltip"
import { CSSProperties, ComponentProps, ReactNode, useRef, useState } from "react"
import "./tooltip.css"

/** Where the tooltip sits relative to its trigger, in the vocabulary the call sites use. */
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

export interface TooltipProps extends Omit<ComponentProps<typeof TooltipPrimitive.Root>, "children"> {
  children?: ReactNode
  /** What the bubble shows. A string is the common case; a node allows inline emphasis. */
  value: ReactNode
  appearance?: "standard" | "compact" | "large"
  /** Class of the trigger element the tooltip wraps. */
  className?: string
  contentClass?: string
  contentStyle?: CSSProperties
  placement?: TooltipPlacement
  /** Distance in pixels between the trigger and the bubble. */
  gutter?: number
  /** Whether the tooltip never opens, such as a hint for content that is not truncated. */
  disabled?: boolean
  inactive?: boolean
  forceOpen?: boolean
  triggerTabIndex?: number
  /**
   * Whether the bubble may extend over the window edges. Radix keeps it inside the viewport's padding always, so this
   * only records the caller's intent for the stylesheet; it never widens the collision boundary.
   */
  ignoreSafeArea?: boolean
}

/**
 * A tooltip on the element it wraps.
 *
 * The open state belongs to Radix alone. The component keeps a single uncontrolled-with-override model: `forceOpen`
 * wins when a caller supplies it, `open` wins over the tooltip's own pointer and focus handling, and otherwise Radix
 * decides. Keeping a second `visible` flag meant the component rendered `open` on every pass, so Radix could never
 * close a bubble it had opened, and the trigger's menu state had to be mirrored by a mutation observer whose callback
 * re-entered this render through fresh state.
 *
 * The content mounts on the first interaction that could need it: most triggers (an action on every timeline row, a
 * copy button on every code block) are never hovered, and a Radix tooltip is dozens of computations and listeners per
 * trigger. A controlled caller mounts it at once.
 */
export function Tooltip({
  children,
  appearance,
  className,
  contentClass,
  contentStyle,
  placement,
  gutter,
  disabled,
  inactive,
  forceOpen,
  triggerTabIndex,
  ignoreSafeArea,
  value,
  open,
  onOpenChange,
  delayDuration,
  ...others
}: TooltipProps) {
  const trigger = useRef<HTMLDivElement>(null)
  const [touched, setTouched] = useState(false)

  const controlled = forceOpen !== undefined || open !== undefined
  const shown = forceOpen ?? open
  // An unopened tooltip pays for no portal. A controlled one has to be there for the first open to be instant.
  const shouldMount = touched || (controlled && shown !== false)

  const change = (next: boolean) => {
    if (next) setTouched(true)
    onOpenChange?.(next)
  }

  if (inactive || disabled) return <>{children}</>

  return (
    <TooltipPrimitive.Root
      {...others}
      open={shown}
      onOpenChange={change}
      delayDuration={delayDuration ?? 400}
    >
      <TooltipPrimitive.Trigger asChild>
        <div
          ref={trigger}
          tabIndex={triggerTabIndex}
          data-component="tooltip-v2-trigger"
          className={className}
          onPointerEnter={() => setTouched(true)}
          onFocus={() => setTouched(true)}
        >
          {children}
        </div>
      </TooltipPrimitive.Trigger>
      {shouldMount && (
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side(placement)}
            align={align(placement)}
            sideOffset={gutter ?? 4}
            data-component="tooltip-v2"
            data-appearance={appearance ?? "compact"}
            data-placement={placement ?? "top"}
            data-force-open={forceOpen}
            data-ignore-safe-area={ignoreSafeArea ? "" : undefined}
            className={contentClass}
            style={contentStyle}
          >
            {value}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      )}
    </TooltipPrimitive.Root>
  )
}

/** The two axes Radix positions on, narrowed to its own unions. */
function side(placement: TooltipPlacement | undefined): ComponentProps<typeof TooltipPrimitive.Content>["side"] {
  const value = placement?.split("-")[0]
  if (value === "top" || value === "bottom" || value === "left" || value === "right") return value
  return "top"
}

function align(placement: TooltipPlacement | undefined): ComponentProps<typeof TooltipPrimitive.Content>["align"] {
  const value = placement?.split("-")[1]
  if (value === "start" || value === "end") return value
  return "center"
}
