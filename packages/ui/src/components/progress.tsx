/** @jsxImportSource react */
import { clsx } from "clsx"
import * as ProgressPrimitive from "@radix-ui/react-progress"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
export interface ProgressProps extends ParentProps<ComponentProps<typeof ProgressPrimitive.Root>> {
  hideLabel?: boolean
  showValueLabel?: boolean
}
export function Progress({ children, className, hideLabel, showValueLabel, ...others }: ProgressProps) {
  return (
    <ProgressPrimitive.Root
      {...others}
      data-component="progress"
      className={clsx(className)}
    >
      {(children || showValueLabel) && (
        <div data-slot="progress-header">
          {children && (
            <ProgressPrimitive.Label
              data-slot="progress-label"
              className={clsx({
                "sr-only": hideLabel,
              })}
            >
              {children}
            </ProgressPrimitive.Label>
          )}
          {showValueLabel && <ProgressPrimitive.Label data-slot="progress-value-label" />}
        </div>
      )}
      <ProgressPrimitive.Indicator data-slot="progress-fill" />
    </ProgressPrimitive.Root>
  )
}
