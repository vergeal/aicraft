/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, CSSProperties } from "react"
import { syncSpinPhase } from "../../hooks/spin-phase"
import "./glow-orb.css"
type StyleVariables = Record<`--${string}`, string | number | undefined>
/**
 * Four blurred copies under a solid core give a glowing orb. Geometry and blur radius scale from one size variable,
 * so the same shape reads at 12px and at 96px.
 * `width` and `height` size it like an SVG's attributes, below any CSS size.
 */
export function GlowOrb(
  props: Omit<ComponentProps<"span">, "style"> & {
    "data-component"?: string
    width?: number
    height?: number
    style?: CSSProperties
  },
) {
  const { className, width, height, style, ...rest } = props
  const size = width ?? height
  return (
    <span
      {...rest}
      ref={syncSpinPhase}
      data-component={props["data-component"] ?? "glow-orb"}
      data-slot="glow-orb"
      className={clsx(className)}
      style={
        {
          ...style,
          "--glow-orb-size": size === undefined ? undefined : `${size}px`,
        } as CSSProperties & StyleVariables
      }
    >
      <span />
      <span />
      <span />
      <span />
    </span>
  )
}
