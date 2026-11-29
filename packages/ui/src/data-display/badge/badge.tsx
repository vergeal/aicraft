/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
export interface BadgeProps extends ComponentProps<"span"> {
  appearance?: "standard" | "compact"
  variant?: "neutral" | "accent" | "subtle"
}
export function Badge({ className, classList, children, appearance, variant, ...rest }: BadgeProps) {
  return (
    <span
      {...rest}
      data-component="tag"
      data-appearance={appearance ?? "compact"}
      data-variant={variant ?? "neutral"}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </span>
  )
}
