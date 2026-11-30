/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, CSSProperties } from "react"
import "./avatar.css"
const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, {
        granularity: "grapheme",
      })
    : undefined
function first(value: string) {
  if (!value) return ""
  if (!segmenter) return Array.from(value)[0] ?? ""
  return segmenter.segment(value)[Symbol.iterator]().next().value?.segment ?? Array.from(value)[0] ?? ""
}
type StyleVariables = Record<`--${string}`, string | number | undefined>
export interface AvatarProps extends ComponentProps<"div"> {
  fallback: string
  src?: string
  background?: string
  foreground?: string
  size?: "small" | "normal" | "large"
  kind?: "user" | "org"
}
export function Avatar({ fallback, src, background, foreground, size, kind, className, style, ...rest }: AvatarProps) {
  return (
    <div
      {...rest}
      data-component="avatar-v2"
      data-size={size || "large"}
      data-kind={kind || "user"}
      data-has-image={src ? "" : undefined}
      className={clsx(className)}
      style={{
        ...style,
        ...(!src && background ? { "--avatar-bg": background } : {}),
        ...(!src && foreground ? { "--avatar-fg": foreground } : {}),
      } as CSSProperties & StyleVariables}
    >
      {src ? <img src={src} draggable={false} data-slot="avatar-image" alt="" /> : first(fallback)}
    </div>
  )
}
