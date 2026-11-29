/** @jsxImportSource react */
import { ComponentProps } from "react"
export type InlineInputProps = ComponentProps<"input"> & {
  width?: string
}
export function InlineInput({ className, width, style, ...others }: InlineInputProps) {
  const style = () => {
    if (!style)
      return {
        width: width,
      }
    if (typeof style === "string") {
      if (!width) return style
      return `${style};width:${width}`
    }
    if (!width) return style
    return {
      ...style,
      width: width,
    }
  }
  return <input data-component="inline-input" className={className} style={style()} {...others} />
}
