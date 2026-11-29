/** @jsxImportSource react */
import { clsx } from "clsx"
import * as Switch from "@radix-ui/react-switch"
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
    <Switch.Root {...others} className={className} data-component="switch" data-appearance={appearance ?? "compact"}>
      <Switch.Root data-slot="switch-input" />
      {children && (
        <Switch.Label
          data-slot="switch-label"
          className={clsx({
            "sr-only": hideLabel,
          })}
        >
          {children}
        </Switch.Label>
      )}
      {description && <Switch.Description data-slot="switch-description">{description}</Switch.Description>}
      <Switch.Root data-slot="switch-control">
        <Switch.Thumb data-slot="switch-thumb" />
      </Switch.Root>
      <Switch.ErrorMessage data-slot="switch-error" />
    </Switch.Root>
  )
}
