/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
export interface DockTrayProps extends ComponentProps<"div"> {
  attach?: "none" | "top"
}
export function DockShell({ children, className, ...rest }: ComponentProps<"div">) {
  return (
    <div
      {...rest}
      data-dock-surface="shell"
      className={clsx(className)}
    >
      {children}
    </div>
  )
}
export function DockTray({ attach, children, className, ...rest }: DockTrayProps) {
  return (
    <div
      {...rest}
      data-dock-surface="tray"
      data-dock-attach={attach || "none"}
      className={clsx(className)}
    >
      {children}
    </div>
  )
}
