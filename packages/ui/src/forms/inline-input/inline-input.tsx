/** @jsxImportSource react */
import { ComponentProps } from "react"
import "./inline-input.css"
export type InlineInputProps = ComponentProps<"input"> & {
  width?: string
}
export function InlineInput({ className, width, style, ...others }: InlineInputProps) {
  return (
    <input
      data-component="inline-input"
      className={className}
      style={width ? { ...style, width } : style}
      {...others}
    />
  )
}
