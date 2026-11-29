/** @jsxImportSource react */
import { clsx } from "clsx"
import * as Progress from "@radix-ui/react-progress"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
export interface ProgressProps extends ParentProps<ComponentProps<typeof Progress.Root>> {
  hideLabel?: boolean
  showValueLabel?: boolean
}
export function Progress({ children, className, classList, hideLabel, showValueLabel, ...others }: ProgressProps) {
  return (
    <Progress.Root
      {...others}
      data-component="progress"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {(children || showValueLabel) && (
        <div data-slot="progress-header">
          {children && (
            <Progress.Label
              data-slot="progress-label"
              className={clsx({
                "sr-only": hideLabel,
              })}
            >
              {children}
            </Progress.Label>
          )}
          {showValueLabel && <Progress.Label data-slot="progress-value-label" />}
        </div>
      )}
      <Progress.Indicator data-slot="progress-fill" />
    </Progress.Root>
  )
}
