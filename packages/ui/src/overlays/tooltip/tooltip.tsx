/** @jsxImportSource react */
import * as TooltipPrimitive from "@radix-ui/react-tooltip"
import { useCallback, useState, type CSSProperties, type ComponentProps, type ReactNode } from "react"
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

export interface TooltipProps extends Omit<ComponentProps<typeof TooltipPrimitive.Root>, "children" | "open" | "onOpenChange"> {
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
  /** Render only the trigger. Radix never mounts, so no listener or popper state exists. */
  inactive?: boolean
  /** Never open, but keep the trigger mounted. Use it when the hint is useful only sometimes. */
  disabled?: boolean
  /** Hold the bubble open regardless of pointer and focus. */
  forceOpen?: boolean
  /** Take the bubble open state. Always honoured in controlled mode, never mixed with `forceOpen`. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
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
 * The open state is always controlled: the component owns `hovered`/`focused` and hands Radix one boolean. The
 * translated Solid version let Radix hold the state while the component passed `open` only sometimes, so a caller
 * whose hint appeared conditionally — `forceOpen={collapsed ? false : undefined}`, driven by a resize measurement —
 * flipped the primitive between controlled and uncontrolled on every measurement, and each flip re-entered that
 * measurement through a state write.
 *
 * Nothing here decides to open because a menu or a disclosure inside the trigger is expanded. A trigger that wraps a
 * popup keeps the hint quiet by sharing the same `open` flag through `open`/`onOpenChange`.
 */
export function Tooltip({
  children,
  appearance = "compact",
  className,
  contentClass,
  contentStyle,
  placement = "top",
  gutter,
  inactive,
  disabled,
  forceOpen,
  open,
  onOpenChange,
  triggerTabIndex,
  ignoreSafeArea,
  value,
  delayDuration,
  ...others
}: TooltipProps) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)

  // A controlled caller wins over the pointer; a forced open wins over everything. Every branch is a boolean, so the
  // primitive stays in its controlled mode for the component's whole life.
  const shown = forceOpen ?? open ?? (hovered || focused)

  const change = useCallback(
    (next: boolean) => {
      if (next) {
        // Radix reports a pointer-driven open; mirror it only while nobody else owns the state.
        if (open === undefined && forceOpen === undefined) setHovered(true)
      } else {
        setHovered(false)
        setFocused(false)
      }
      if (!next) onOpenChange?.(false)
    },
    [open, forceOpen, onOpenChange],
  )

  // A disabled tooltip keeps its trigger in place but never opens: no portal is mounted, so the trigger's layout is
  // untouched and a measurement that watches it cannot be fed back.
  const enabled = !inactive && !disabled

  if (!enabled) return <>{children}</>

  return (
    <TooltipPrimitive.Root
      {...others}
      open={shown}
      onOpenChange={change}
      delayDuration={delayDuration ?? 400}
    >
      <TooltipPrimitive.Trigger asChild>
        <div
          tabIndex={triggerTabIndex}
          data-component="tooltip-v2-trigger"
          className={className}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        >
          {children}
        </div>
      </TooltipPrimitive.Trigger>
      {shown && (
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side(placement)}
            align={align(placement)}
            sideOffset={gutter ?? 4}
            data-component="tooltip-v2"
            data-appearance={appearance}
            data-placement={placement}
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
function side(placement: TooltipPlacement): ComponentProps<typeof TooltipPrimitive.Content>["side"] {
  const value = placement.split("-")[0]
  if (value === "top" || value === "bottom" || value === "left" || value === "right") return value
  return "top"
}

function align(placement: TooltipPlacement): ComponentProps<typeof TooltipPrimitive.Content>["align"] {
  const value = placement.split("-")[1]
  if (value === "start" || value === "end") return value
  return "center"
}
