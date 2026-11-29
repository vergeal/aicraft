/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
export function SplitButton({ className, classList, children, ...rest }: ParentProps<ComponentProps<"div">>) {
  return (
    <div
      data-component="split-button-v2"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
      {...rest}
    >
      {children}
    </div>
  )
}
export function SplitButtonAction({ className, classList, ...rest }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-component="split-button-v2-action"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
      {...rest}
    />
  )
}
export function SplitButtonMenuTrigger({ className, classList, ...rest }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-component="split-button-v2-menu-trigger"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
      {...rest}
    />
  )
}
