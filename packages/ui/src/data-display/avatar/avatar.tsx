/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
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
export interface AvatarProps extends ComponentProps<"div"> {
  fallback: string
  src?: string
  background?: string
  foreground?: string
  size?: "small" | "normal" | "large"
  kind?: "user" | "org"
}
export function Avatar({
  fallback,
  src,
  background,
  foreground,
  size,
  kind,
  className,
  classList,
  style,
  ...rest
}: AvatarProps) {
  const src = src // did this so i can zero it out to test fallback

  return (
    <div
      {...rest}
      data-component="avatar-v2"
      data-size={size || "large"}
      data-kind={kind || "user"}
      data-has-image={src ? "" : undefined}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
      style={{
        ...(typeof style === "object" ? style : {}),
        ...(!src && background
          ? {
              "--avatar-bg": background,
            }
          : {}),
        ...(!src && foreground
          ? {
              "--avatar-fg": foreground,
            }
          : {}),
      }}
    >
      {src ? <img src={src} draggable={false} data-slot="avatar-image" /> : first(fallback)}
    </div>
  )
}
