/** @jsxImportSource react */
import { clsx } from "clsx"
import { ParentProps } from "@aicraft/ui/react"
export function SessionRouteFrame(
  props: ParentProps<{
    padded?: boolean
  }>,
) {
  return (
    <div
      className="relative flex size-full flex-col"
      className={clsx({
        "ps-0 pe-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]":
          props.padded,
      })}
    >
      {props.children}
    </div>
  )
}
export function SessionPanelFrame(
  props: ParentProps<{
    raised?: boolean
  }>,
) {
  return (
    <div
      data-slot="session-panel"
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--shell-panel-radius,10px)] bg-v2-background-bg-base"
      className={clsx({
        "shadow-[var(--v2-elevation-raised)]": props.raised,
      })}
    >
      {props.children}
    </div>
  )
}
