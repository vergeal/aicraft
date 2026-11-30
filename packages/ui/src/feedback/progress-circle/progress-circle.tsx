/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
import "./progress-circle.css"
export interface ProgressCircleProps extends ComponentProps<"svg"> {
  percentage?: number
  appearance?: "compact" | "indicator"
  size?: number
  strokeWidth?: number
}
export function ProgressCircle({
  percentage,
  appearance = "compact",
  size,
  strokeWidth,
  className,
  ...rest
}: ProgressCircleProps) {
  const viewBoxSize = appearance === "indicator" ? 16 : 14
  const stroke = strokeWidth ?? (appearance === "indicator" ? 3 : 1.5)
  const center = viewBoxSize / 2
  const radius = center - stroke / 2
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - Math.max(0, Math.min(100, percentage || 0)) / 100)
  const box = size ?? viewBoxSize
  return (
    <svg
      {...rest}
      width={box}
      height={box}
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      fill="none"
      data-component="progress-circle"
      data-appearance={appearance}
      className={clsx(className)}
    >
      <circle cx={center} cy={center} r={radius} data-slot="progress-circle-background" strokeWidth={stroke} />
      {appearance === "indicator" && (
        <circle
          cx={center}
          cy={center}
          r={radius}
          data-slot="progress-circle-background-overlay"
          strokeWidth={stroke}
        />
      )}
      <circle
        cx={center}
        cy={center}
        r={radius}
        data-slot="progress-circle-progress"
        strokeWidth={stroke}
        strokeDasharray={circumference.toString()}
        strokeDashoffset={offset}
      />
    </svg>
  )
}
