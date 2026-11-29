/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, CSSProperties } from "react"
type StyleVariables = Record<`--${string}`, string | number | undefined>
import { syncSpinPhase } from "../hooks/spin-phase"

// Every AI activity spinner (busy session tabs, the activity chip, subagents, tool cards) shows this thin ring.
// Non-AI loading uses Loader.

/**
 * A 16-unit viewBox keeps the ring crisp at every size. The track sits under a quarter arc that the compositor
 * rotates, so a spinner only transforms and never restyles or repaints.
 * `width` and `height` size it like an SVG's attributes, below any CSS size.
 */
export function Spinner(
  props: Omit<ComponentProps<"span">, "style"> & {
    "data-component"?: string
    width?: number
    height?: number
    style?: CSSProperties
  },
) {
  const { className, width, height, style, ...rest } = props
  return (
    <span
      {...rest}
      ref={syncSpinPhase}
      data-component={props["data-component"] ?? "spinner"}
      data-slot="spinner-dots"
      className={clsx(className)}
      style={
        {
          ...style,
          "--spinner-width": width === undefined ? undefined : `${width}px`,
          "--spinner-height": height === undefined ? undefined : `${height}px`,
        } as CSSProperties & StyleVariables
      }
    >
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" opacity="0.18" />
        <circle
          cx="8"
          cy="8"
          r="6"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeDasharray="10 27.7"
        />
      </svg>
    </span>
  )
}
