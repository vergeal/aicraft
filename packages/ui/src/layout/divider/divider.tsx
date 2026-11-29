/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
export interface DividerProps extends ComponentProps<"div"> {}
export function Divider({ className, classList, ...rest }: DividerProps) {
  return (
    <div
      {...rest}
      role="separator"
      aria-orientation="horizontal"
      data-component="divider-v2"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    />
  )
}
