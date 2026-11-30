/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, JSX, forwardRef } from "react"
import "./icon-button.css"
export interface IconButtonProps extends Omit<ComponentProps<"button">, "children"> {
  icon?: JSX.Element
  size?: "small" | "normal" | "large"
  variant?: "neutral" | "contrast" | "submit" | "ghost" | "ghost-muted"
  state?: "rest" | "hover" | "pressed"
}

// A native button carrying the attributes the stylesheet and every call site already rely on.
// The ref is forwarded so Radix primitives can anchor on it through `asChild`.
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { variant, size, icon, className, state, type, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? "button"}
      disabled={disabled}
      {...rest}
      data-disabled={disabled ? "" : undefined}
      data-component="icon-button-v2"
      data-size={size || "normal"}
      data-variant={variant || "neutral"}
      data-state={state}
      className={clsx(className)}
    >
      {icon}
    </button>
  )
})
