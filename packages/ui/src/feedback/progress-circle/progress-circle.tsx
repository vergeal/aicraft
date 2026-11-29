/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, useMemo } from "react"
export interface ProgressCircleProps extends Pick<ComponentProps<"svg">, "class" | "classList" | "style"> {
  percentage: number
  appearance?: "compact" | "indicator"
  size?: number
  strokeWidth?: number
}
export function ProgressCircle({
  percentage,
  appearance = "compact",
  size = viewBoxSize(),
  strokeWidth = appearance() === "indicator" ? 3 : 1.5,
  className,
  classList,
  ...rest
}: ProgressCircleProps) {
  const viewBoxSize = () => (appearance === "indicator" ? 16 : 14)
  const center = () => viewBoxSize() / 2
  const radius = () => center() - strokeWidth / 2
  const circumference = useMemo(() => 2 * Math.PI * radius(), [])
  const offset = useMemo(() => circumference * (1 - Math.max(0, Math.min(100, percentage || 0)) / 100), [circumference])
  return (
    <svg
      {...rest}
      width={size}
      height={size}
      viewBox={`0 0 ${viewBoxSize()} ${viewBoxSize()}`}
      fill="none"
      data-component="progress-circle"
      data-appearance={appearance}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      <circle
        cx={center()}
        cy={center()}
        r={radius()}
        data-slot="progress-circle-background"
        strokeWidth={strokeWidth}
      />
      {appearance === "indicator" && (
        <circle
          cx={center()}
          cy={center()}
          r={radius()}
          data-slot="progress-circle-background-overlay"
          strokeWidth={strokeWidth}
        />
      )}
      <circle
        cx={center()}
        cy={center()}
        r={radius()}
        data-slot="progress-circle-progress"
        strokeWidth={strokeWidth}
        strokeDasharray={circumference.toString()}
        strokeDashoffset={offset}
      />
    </svg>
  )
}
