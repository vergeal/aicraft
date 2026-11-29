/** @jsxImportSource react */
import { clsx } from "clsx"
import type { CSSProperties } from "react"
import { ProviderIcon } from "@aicraft/ui/provider-icon"
import { Tooltip } from "@aicraft/ui/tooltip"
export function TimelineSeparator(props: {
  label: string
  value?: string
  tooltip?: string
  providerID?: string
  variant?: string
}) {
  const gradient =
    "linear-gradient(90deg, color-mix(in srgb, var(--v2-border-border-base) 0%, transparent) 0%, color-mix(in srgb, var(--v2-border-border-strong) 100%, transparent) 70%)"
  const label = () => (
    <bdi
      data-slot="session-timeline-notice-label"
      dir="auto"
      className={clsx("block truncate", { "shrink-0": !!props.value })}
      title={props.tooltip ? undefined : props.label}
    >
      {props.label}
    </bdi>
  )
  return (
    <div className="flex h-8 w-full items-center gap-3 text-v2-text-text-faint">
      <span
        className="h-px min-w-0 flex-1"
        style={
          {
            backgroundImage: gradient,
          } as CSSProperties
        }
      />
      <span className="flex min-w-0 items-center gap-1 text-[15px] font-[400] leading-text-compact tracking-[-0.04px]">
        {props.providerID && (
          <ProviderIcon id={props.providerID} className="text-v2-icon-icon-faint" aria-hidden="true" />
        )}
        <span className="flex min-w-0 items-center gap-1.5">
          {props.tooltip ? (
            <Tooltip
              appearance="compact"
              placement="top"
              value={<>{props.tooltip}</>}
              className={props.value ? "min-w-0 shrink-0" : "min-w-0"}
              triggerTabIndex={0}
            >
              {label()}
            </Tooltip>
          ) : (
            label()
          )}
          {props.value && (
            <bdi data-slot="session-timeline-notice-value" dir="ltr" className="min-w-0 truncate" title={props.value}>
              {props.value}
            </bdi>
          )}
          {(props.variant && props.variant !== "default" ? props.variant : undefined) && (
            <>
              <span className="flex size-1.5 shrink-0 items-center justify-center" aria-hidden="true">
                <span className="size-[2.25px] rounded-full bg-current" />
              </span>
              <span data-slot="session-timeline-notice-variant" className="shrink-0 capitalize">
                {props.variant && props.variant !== "default" ? props.variant : undefined}
              </span>
            </>
          )}
        </span>
      </span>
      <span
        className="h-px min-w-0 flex-1 -scale-x-100"
        style={
          {
            backgroundImage: gradient,
          } as CSSProperties
        }
      />
    </div>
  )
}
