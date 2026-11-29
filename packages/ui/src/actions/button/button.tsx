/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
import { Icon, type IconProps } from "@aicraft/ui/icon"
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
export function Button({ variant, size, icon, className, disabled, children, type, ...rest }: ButtonProps) {
  return (
    <button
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
}
