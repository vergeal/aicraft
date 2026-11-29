/** @jsxImportSource react */
import { clsx } from "clsx"
import * as Slot from "@radix-ui/react-slot"
import { ComponentProps, JSX, type JSX } from "react"
import { Slot } from "@radix-ui/react-slot"
export interface IconButtonProps
  extends ComponentProps<typeof Slot>,
    Pick<ComponentProps<"button">, "className"> {
  icon?: JSX.Element
  size?: "small" | "normal" | "large"
  variant?: "neutral" | "contrast" | "submit" | "ghost" | "ghost-muted"
  state?: "rest" | "hover" | "pressed"
}

// A native button with the attributes Kobalte's Button sets on one, without its per-instance computations.
export function IconButton({
  variant,
  size,
  icon,
  className,
  state,
  type,
  disabled,
  ...rest
}: ComponentProps<"button"> & IconButtonProps) {
  return (
    <button
      type={type ?? "button"}
      disabled={disabled}
      data-disabled={disabled ? "" : undefined}
      {...rest}
      data-component="icon-button-v2"
      data-size={size || "normal"}
      data-variant={variant || "neutral"}
      data-state={state}
      className={clsx(className)}
    >
      {icon}
    </button>
  )
}
