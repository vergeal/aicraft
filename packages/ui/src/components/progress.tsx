/** @jsxImportSource react */
import { clsx } from "clsx"
import * as ProgressPrimitive from "@radix-ui/react-progress"
import { ComponentProps } from "react"
import { ParentProps } from "../react"
export interface ProgressProps
  extends ParentProps<Omit<ComponentProps<typeof ProgressPrimitive.Root>, "value" | "max">> {
  value?: number
  max?: number
  hideLabel?: boolean
  showValueLabel?: boolean
}

/**
 * Radix has `Root` and `Indicator` only: the label, value label and track are
 * plain elements, because the stylesheet targets those slots by name.
 */
export function Progress({ children, className, hideLabel, showValueLabel, value, max, ...others }: ProgressProps) {
  const fraction = value === undefined ? undefined : Math.max(0, Math.min(1, value / (max ?? 100)))
  return (
    <ProgressPrimitive.Root {...others} value={value} max={max} data-component="progress" className={clsx(className)}>
      {(children || showValueLabel) && (
        <div data-slot="progress-header">
          {children && (
            <span data-slot="progress-label" className={clsx({ "sr-only": hideLabel })}>
              {children}
            </span>
          )}
          {showValueLabel && (
            <span data-slot="progress-value-label">{`${Math.round((fraction ?? 0) * 100)}%`}</span>
          )}
        </div>
      )}
      <div data-slot="progress-track">
        <ProgressPrimitive.Indicator
          data-slot="progress-fill"
          style={fraction === undefined ? undefined : { width: `${fraction * 100}%` }}
        />
      </div>
    </ProgressPrimitive.Root>
  )
}
