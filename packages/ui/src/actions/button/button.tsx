/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, forwardRef } from "react"
import { Icon, type IconProps } from "@aicraft/ui/icon"
import "./button.css"
export interface ButtonProps extends Omit<ComponentProps<"button">, "type"> {
  size?: "small" | "normal" | "large"
  variant?:
    | "neutral"
    | "danger"
    | "warning"
    | "outline"
    | "contrast"
    | "submit"
    | "ghost"
    | "ghost-muted"
    | "ghost-faint"
    | "ghost-danger"
    | "loading"
  icon?: IconProps["name"]
  type?: ComponentProps<"button">["type"]
}

// A native button carrying the attributes the stylesheet and every call site already rely on.
// The ref is forwarded so Radix primitives can anchor on it through `asChild`.
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, icon, className, disabled, children, type, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? "button"}
      disabled={disabled}
      {...rest}
      data-disabled={disabled ? "" : undefined}
      data-component="button-v2"
      data-size={size || "normal"}
      data-variant={variant || "neutral"}
      data-icon={icon}
      className={clsx(className)}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  )
})
