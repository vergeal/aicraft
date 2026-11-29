/** @jsxImportSource react */
import { ComponentProps } from "react"
import { syncSpinPhase } from "../../hooks/spin-phase"
export function Loader({ className, classList, width, height, ...rest }: ComponentProps<"svg">) {
  return (
    <svg
      {...rest}
      ref={syncSpinPhase}
      className={className}
      classList={classList}
      width={width ?? 16}
      height={height ?? 16}
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      data-component="loader-v2"
      aria-hidden={rest["aria-hidden"] ?? "true"}
    >
      <circle cx="8" cy="8" r="6" data-slot="loader-v2-background" strokeWidth="2" />
      <circle
        cx="8"
        cy="8"
        r="6"
        data-slot="loader-v2-progress"
        pathLength="100"
        strokeWidth="2"
        strokeDasharray="33 67"
      />
    </svg>
  )
}
