/** @jsxImportSource react */
import { ComponentProps } from "react"
export interface ExternalLinkProps extends Omit<ComponentProps<"a">, "href"> {
  href: string
}
export function ExternalLink({ href, children, className, target, rel, ...rest }: ExternalLinkProps) {
  return (
    <a
      href={href}
      className={`text-text-strong underline ${className ?? ""}`}
      target={target ?? "_blank"}
      rel={rel ?? "noopener noreferrer"}
      {...rest}
    >
      {children}
    </a>
  )
}
