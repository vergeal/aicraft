/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
import "./divider.css"
export interface DividerProps extends ComponentProps<"div"> {}
export function Divider({ className, ...rest }: DividerProps) {
  return (
    <div
      {...rest}
      role="separator"
      aria-orientation="horizontal"
      data-component="divider-v2"
      className={clsx(className)}
    />
  )
}
