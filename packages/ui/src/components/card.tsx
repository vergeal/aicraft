/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, CSSProperties } from "react"
import { Icon, type IconProps } from "@aicraft/ui/icon"
type Variant = "normal" | "error" | "warning" | "success" | "info"
/** A `--custom-property` and its value, which `CSSProperties` types but does not accept as a key. */
type StyleVariables = Record<`--${string}`, string | number | undefined>
export interface CardProps extends ComponentProps<"div"> {
  variant?: Variant
}
export interface CardTitleProps extends ComponentProps<"div"> {
  variant?: Variant

  /**
   * Optional title icon.
   *
   * - `undefined`: picks a default icon based on `variant` (error/warning/success/info)
   * - `false`/`null`: disables the icon
   * - `Icon` name: forces a specific icon
   */
  icon?: IconProps["name"] | false | null
}
function pick(variant: Variant) {
  if (variant === "error") return "circle-ban-sign" as const
  if (variant === "warning") return "warning" as const
  if (variant === "success") return "circle-check" as const
  if (variant === "info") return "help" as const
  return
}
function mix(style: CSSProperties | undefined, value?: string): CSSProperties {
  if (!value) return style ?? {}
  return {
    ...style,
    "--card-accent": value,
  } as CSSProperties & StyleVariables
}
export function Card({ variant = "normal", style, className, children, ...rest }: CardProps) {
  const accent = (v: Variant) => {
    if (v === "error") return "var(--v2-state-fg-danger)"
    if (v === "warning") return "var(--icon-warning-active)"
    if (v === "success") return "var(--icon-success-active)"
    if (v === "info") return "var(--icon-info-active)"
    return
  }
  return (
    <div {...rest} data-component="card" data-variant={variant} style={mix(style, accent(variant))} className={clsx(className)}>
      {children}
    </div>
  )
}
export function CardTitle({ variant = "normal", icon, className, children, ...rest }: CardTitleProps) {
  const show = icon !== false && icon !== null
  const name = !show ? undefined : typeof icon === "string" ? icon : pick(variant)
  const placeholder = !name
  return (
    <div {...rest} data-slot="card-title" className={clsx(className)}>
      {show && (
        <span data-slot="card-title-icon" data-placeholder={placeholder || undefined}>
          <Icon name={name ?? "dash"} size="small" />
        </span>
      )}
      {children}
    </div>
  )
}
export function CardDescription({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div {...rest} data-slot="card-description" className={clsx(className)}>
      {children}
    </div>
  )
}
export function CardActions({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div {...rest} data-slot="card-actions" className={clsx(className)}>
      {children}
    </div>
  )
}
