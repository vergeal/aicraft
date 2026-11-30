/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
import "./keybind.css"
export interface KeybindProps extends ComponentProps<"div"> {
  keys: string[]
  variant?: "neutral" | "ghost" | "outline"
}
export function Keybind({ keys, variant, className, ...rest }: KeybindProps) {
  return (
    <div
      {...rest}
      data-component="keybind-v2"
      data-variant={variant || "neutral"}
      className={clsx(className)}
    >
      {keys.map((key) => (
        <div data-slot="keybind-v2-key">
          <span data-slot="keybind-v2-label">{key}</span>
        </div>
      ))}
    </div>
  )
}
