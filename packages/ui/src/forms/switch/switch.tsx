/** @jsxImportSource react */
import { clsx } from "clsx"
import * as SwitchPrimitive from "@radix-ui/react-switch"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
export interface SwitchProps extends ParentProps<ComponentProps<typeof Root>> {
  // I think we should consolidate - ask designers.
  appearance?: "standard" | "compact"
  hideLabel?: boolean
  description?: string
}
export function Switch({ children, className, appearance, hideLabel, description, ...others }: SwitchProps) {
  return (
    <SwitchPrimitive.Root {...others} className={className} data-component="switch" data-appearance={appearance ?? "compact"}>
      <SwitchPrimitive.Root data-slot="switch-input" />
      {children && (
        <SwitchPrimitive.Label
          data-slot="switch-label"
          className={clsx({
            "sr-only": hideLabel,
          })}
        >
          {children}
        </SwitchPrimitive.Label>
      )}
      {description && <SwitchPrimitive.Description data-slot="switch-description">{description}</SwitchPrimitive.Description>}
      <SwitchPrimitive.Root data-slot="switch-control">
        <SwitchPrimitive.Thumb data-slot="switch-thumb" />
      </SwitchPrimitive.Root>
      <SwitchPrimitive.ErrorMessage data-slot="switch-error" />
    </SwitchPrimitive.Root>
  )
}
