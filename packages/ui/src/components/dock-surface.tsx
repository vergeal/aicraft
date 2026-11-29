/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
export interface DockTrayProps extends ComponentProps<"div"> {
  attach?: "none" | "top"
}
export function DockShell({ children, className, classList, ...rest }: ComponentProps<"div">) {
  return (
    <div
      {...rest}
      data-dock-surface="shell"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </div>
  )
}
export function DockTray({ attach, children, className, classList, ...rest }: DockTrayProps) {
  return (
    <div
      {...rest}
      data-dock-surface="tray"
      data-dock-attach={attach || "none"}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </div>
  )
}
