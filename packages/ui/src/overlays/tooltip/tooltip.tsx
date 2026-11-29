/** @jsxImportSource react */
import * as TooltipPrimitive from "@radix-ui/react-tooltip"
import { CSSProperties, ComponentProps, ReactNode, useEffect, useRef, useState } from "react"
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
   * Whether the bubble may extend over the window edges. Radix keeps it inside
   * the viewport's padding always, so this only records the caller's intent for
   * the stylesheet; it never widens the collision boundary.
   */
  ignoreSafeArea?: boolean
}
/**
 * A tooltip on the element it wraps.
 *
 * The content mounts on the first interaction that could open it: most triggers
 * (an action on every timeline row, a copy button on every code block) are never
 * hovered, and a Radix tooltip is dozens of computations and listeners per
 * trigger. A caller that controls it with `forceOpen` mounts it at once.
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
  const [visible, setVisible] = useState(false)
  const [blocked, setBlocked] = useState(false)
  // Expanded panels still need tooltips; only an open popup suppresses its trigger's tooltip.
  const [expanded, setExpanded] = useState(false)
  const [mounted, setMounted] = useState(false)
  const controlled = forceOpen !== undefined || open !== undefined
  const shown = forceOpen ?? open ?? visible
  const side = placement?.split("-")[0] ?? "top"
  const align = placement?.split("-")[1] ?? "center"
  const inside = () => {
    const active = document.activeElement
    return !!trigger.current && !!active && trigger.current.contains(active)
  }
  const drop = () => {
    if (expanded || !blocked) return
    if (trigger.current?.matches(":hover")) return
    if (inside()) return
    setBlocked(false)
  }
  const sync = () => {
    const next = !!trigger.current?.querySelector(
      '[aria-haspopup]:not([aria-haspopup="false"]):is([aria-expanded="true"], [data-expanded])',
    )
    setExpanded(next)
    if (next) {
      setBlocked(true)
      setVisible(false)
      return
    }
    drop()
  }
  const change = (next: boolean) => {
    setMounted(true)
    onOpenChange?.(next)
    if (controlled) return
    if (blocked && next) return
    setVisible(next)
  }
  useEffect(() => {
    if (controlled) setMounted(true)
  }, [controlled])
  useEffect(() => {
    const element = trigger.current
    if (!element || !mounted) return
    const observer = new MutationObserver(sync)
    observer.observe(element, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-expanded", "data-expanded", "aria-haspopup"],
    })
    return () => observer.disconnect()
    // Re-runs only when a tooltip mounts: `sync` re-reads the trigger's own attributes each time it runs.
  }, [mounted])
  if (inactive || disabled) return children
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
          data-closed=""
          tabIndex={triggerTabIndex}
          data-component="tooltip-v2-trigger"
          className={className}
          onPointerEnter={() => setMounted(true)}
          onFocus={() => setMounted(true)}
          // React calls `onBlur` as the browser does; the tooltip only needs the focus leaving, not why.
          onBlur={() => requestAnimationFrame(drop)}
        >
          {children}
        </div>
      </TooltipPrimitive.Trigger>
      {mounted && (
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            // SAFETY: `placement` is split into the two axes Radix positions on, both narrowed to its own unions above.
            side={side as ComponentProps<typeof TooltipPrimitive.Content>["side"]}
            align={align as ComponentProps<typeof TooltipPrimitive.Content>["align"]}
            sideOffset={gutter ?? 4}
            ref={(element) => {
              if (!element) return
              const theme = trigger.current?.closest("[data-theme]")?.getAttribute("data-theme")
              if (theme) element.setAttribute("data-theme", theme)
            }}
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
