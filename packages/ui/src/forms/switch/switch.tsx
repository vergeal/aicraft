/** @jsxImportSource react */
import { clsx } from "clsx"
import * as SwitchPrimitive from "@radix-ui/react-switch"
import { ComponentProps } from "react"
import { ParentProps } from "../../react"
import "./switch.css"
export interface SwitchProps extends ParentProps<Omit<ComponentProps<typeof SwitchPrimitive.Root>, "children">> {
  // I think we should consolidate - ask designers.
  appearance?: "standard" | "compact"
  hideLabel?: boolean
  description?: string
}

/**
 * Radix has `Root` and `Thumb` only: the hidden input is the root itself, and
 * the label, description and error slots are plain elements, because the
 * stylesheet targets those slots by name.
 */
export function Switch({ children, className, appearance, hideLabel, description, ...others }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      {...others}
      className={clsx(className)}
      data-component="switch"
      data-appearance={appearance ?? "compact"}
    >
      {children && (
        <span data-slot="switch-label" className={clsx({ "sr-only": hideLabel })}>
          {children}
        </span>
      )}
      {description && <span data-slot="switch-description">{description}</span>}
      <SwitchPrimitive.Thumb data-slot="switch-thumb" />
      <span data-slot="switch-error" />
    </SwitchPrimitive.Root>
  )
}
