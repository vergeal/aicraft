/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
import { Icon, type IconProps } from "@aicraft/ui/icon"
type Variant = "normal" | "error" | "warning" | "success" | "info"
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
function mix(style: ComponentProps<"div">["style"], value?: string) {
  if (!value) return style
  if (!style)
    return {
      "--card-accent": value,
    }
  if (typeof style === "string") return `${style};--card-accent:${value};`
  return {
    ...(style as Record<string, string | number>),
    "--card-accent": value,
  }
}
export function Card({ variant = "normal", style, className, classList, ...rest }: CardProps) {
  const accent = () => {
    const v = variant
    if (v === "error") return "var(--v2-state-fg-danger)"
    if (v === "warning") return "var(--icon-warning-active)"
    if (v === "success") return "var(--icon-success-active)"
    if (v === "info") return "var(--icon-info-active)"
    return
  }
  return (
    <div
      {...rest}
      data-component="card"
      data-variant={variant}
      style={mix(style, accent())}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </div>
  )
}
export function CardTitle({ variant = "normal", icon, className, classList, children, ...rest }: CardTitleProps) {
  const show = () => icon !== false && icon !== null
  const name = () => {
    if (icon === false || icon === null) return
    if (typeof icon === "string") return icon
    return pick(variant ?? "normal")
  }
  const placeholder = () => !name()
  return (
    <div
      {...rest}
      data-slot="card-title"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {show() && (
        <span data-slot="card-title-icon" data-placeholder={placeholder() || undefined}>
          <Icon name={name() ?? "dash"} size="small" />
        </span>
      )}
      {children}
    </div>
  )
}
export function CardDescription({ className, classList, children, ...rest }: ComponentProps<"div">) {
  return (
    <div
      {...rest}
      data-slot="card-description"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </div>
  )
}
export function CardActions({ className, classList, children, ...rest }: ComponentProps<"div">) {
  return (
    <div
      {...rest}
      data-slot="card-actions"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </div>
  )
}
