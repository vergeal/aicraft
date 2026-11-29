/** @jsxImportSource react */
import { clsx } from "clsx"
import { Slot } from "@radix-ui/react-slot"
import { ComponentProps } from "react"
import { Icon, type IconProps } from "@aicraft/ui/icon"
export interface ButtonProps
  extends Omit<ComponentProps<typeof Slot>, "type">,
    Pick<ComponentProps<"button">, "className" | "children" | "type"> {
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
}

// A native button with the attributes Kobalte's Button sets on one, without its per-instance computations.
export function Button({ variant, size, icon, className, classList, disabled, children, ...rest }: ButtonProps) {
  return (
    <button
      // A type the caller passes in `rest` replaces this default.
      type="button"
      disabled={disabled}
      data-disabled={disabled ? "" : undefined}
      {...rest}
      data-component="button-v2"
      data-size={size || "normal"}
      data-variant={variant || "neutral"}
      data-icon={icon}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  )
}
