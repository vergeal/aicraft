/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
import "./split-button.css"
export function SplitButton({ className, children, ...rest }: ParentProps<ComponentProps<"div">>) {
  return (
    <div
      data-component="split-button-v2"
      className={clsx(className)}
      {...rest}
    >
      {children}
    </div>
  )
}
export function SplitButtonAction({ className, ...rest }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-component="split-button-v2-action"
      className={clsx(className)}
      {...rest}
    />
  )
}
export function SplitButtonMenuTrigger({ className, ...rest }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-component="split-button-v2-menu-trigger"
      className={clsx(className)}
      {...rest}
    />
  )
}
