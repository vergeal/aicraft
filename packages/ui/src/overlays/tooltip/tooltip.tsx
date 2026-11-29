/** @jsxImportSource react */
import { createPortal } from "react-dom"
import * as TooltipPrimitive from "@radix-ui/react-tooltip"
import { CSSProperties, ComponentProps, JSX, type ComponentProps, useEffect } from "react"
import { createStore, mutate, snapshot } from "@aicraft/ui/state"
export interface TooltipProps extends ComponentProps<typeof Root> {
  value: JSX.Element
  appearance?: "standard" | "compact" | "large"
  class?: string
  contentClass?: string
  contentStyle?: CSSProperties
  inactive?: boolean
  forceOpen?: boolean
  triggerTabIndex?: number
}
type TriggerHandlers = {
  onPointerEnter?: (event: PointerEvent) => void
  onFocus?: (event: FocusEvent) => void
}
export function Tooltip({
  children,
  appearance,
  className,
  contentClass,
  contentStyle,
  inactive,
  forceOpen,
  triggerTabIndex,
  ignoreSafeArea,
  value,
  ...others
}: TooltipProps) {
  let ref: HTMLDivElement | undefined
  let handlers: TriggerHandlers | undefined
  const store = createStore({
    open: false,
    block: false,
    expand: false,
    // Kobalte's tooltip costs dozens of computations and listeners per trigger, and most triggers (an action on every
    // timeline row, a copy button on every code block) are never hovered. It mounts on the first interaction that
    // could open it, or as soon as a caller controls it with forceOpen.
    mounted: false,
  })
  const close = () => mutate(store, (d) => { d.open = false })
  const controlled = () => forceOpen !== undefined
  const inside = () => {
    const active = document.activeElement
    if (!ref || !active) return false
    return ref.contains(active)
  }
  const drop = (expand = snapshot(store).expand) => {
    if (expand || !snapshot(store).block) return
    if (ref?.matches(":hover")) return
    if (inside()) return
    mutate(store, (d) => { d.block = false })
  }
  const sync = () => {
    // Expanded panels still need tooltips; only an open popup suppresses its trigger's tooltip.
    const expand = !!ref?.querySelector(
      '[aria-haspopup]:not([aria-haspopup="false"]):is([aria-expanded="true"], [data-expanded])',
    )
    mutate(store, (d) => { d.expand = expand })
    if (expand) {
      mutate(store, (d) => { d.block = true })
      close()
      return
    }
    drop(expand)
  }
  const leave = () => {
    // Kobalte's own pointerleave handler runs after this one and only starts the
    // skip-delay window for neighbouring tooltips if it still sees this one open.
    queueMicrotask(() => {
      if (!inside()) close()
      drop()
    })
  }
  const mount = (event: PointerEvent | FocusEvent) => {
    if (snapshot(store).mounted) return
    mutate(store, (d) => { d.mounted = true })

    // Kobalte attached its listeners while this event was being dispatched, too late to receive it.
    if (event instanceof PointerEvent) handlers?.onPointerEnter?.(event)
    else handlers?.onFocus?.(event)
  }
  useEffect(() => {
    if (controlled()) mutate(store, (d) => { d.mounted = true })
  }, [])
  useEffect(() => {
    if (!ref || !snapshot(store).mounted) return
    sync
    const obs = new MutationObserver(sync)
    obs.observe(ref, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-expanded", "data-expanded", "aria-haspopup"],
    })
    useEffect(() => {
      return () => obs.disconnect()
    }, [])
  }, [])
  let justClickedTrigger = false

  // Kobalte's trigger takes over the element rendered below instead of rendering one, so mounting the tooltip leaves
  // the trigger and its children in place, with their focus and hover.
  const adopt = (triggerProps: TriggerHandlers) => {
    handlers = triggerProps
    if (!ref) return null
    // Kobalte owns the open state attributes from here, and spread never removes an attribute it did not set, so a
    // tooltip that mounts open would keep the closed marker.
    ref.removeAttribute("data-closed")
    spread(ref, triggerProps, false, true)
    return null
  }
  return inactive ? (
    children
  ) : (
    <>
      <div
        ref={(el) => {
          ref = el
          // Kobalte's trigger sets this on the element it renders; it sets it again here once it mounts.
          el.setAttribute("type", "button")
        }}
        data-closed=""
        tabIndex={triggerTabIndex}
        data-component="tooltip-v2-trigger"
        className={className}
        onPointerEnter={mount}
        onFocus={mount}
        onFocusOut={() => requestAnimationFrame(() => drop())}
      >
        {children}
      </div>
      {snapshot(store).mounted && (
        <TooltipPrimitive.Root
          gutter={4}
          openDelay={400}
          skipDelayDuration={300}
          {...others}
          closeDelay={0}
          ignoreSafeArea={ignoreSafeArea ?? true}
          open={controlled() ? forceOpen : snapshot(store).open}
          onOpenChange={(open) => {
            if (controlled()) return
            if (snapshot(store).block && open) return
            if (justClickedTrigger) {
              justClickedTrigger = false
              return
            }
            mutate(store, (d) => { d.open = open })
          }}
        >
          {/* Kobalte calls leave inside its own pointerleave listener. As a separate listener, its microtask would
                close the tooltip before Kobalte's listener ran, which then skipped the skip-delay window. */}
          <TooltipPrimitive.Trigger as={adopt} onPointerLeave={leave} />
          {createPortal(
            <TooltipPrimitive.Content
              ref={(el) => {
                const theme = ref?.closest("[data-theme]")?.getAttribute("data-theme")
                if (theme) el.setAttribute("data-theme", theme)
              }}
              data-component="tooltip-v2"
              data-appearance={appearance ?? "compact"}
              data-placement={props.placement}
              data-force-open={forceOpen}
              className={contentClass}
              style={contentStyle}
              onPointerDownOutside={(e) => {
                if (ref === e.target || (e.target instanceof Node && ref?.contains(e.target))) {
                  justClickedTrigger = true
                }
                e.preventDefault()
              }}
            >
              {value}
            </TooltipPrimitive.Content>,
            document.body,
          )}
        </TooltipPrimitive.Root>
      )}
    </>
  )
}
