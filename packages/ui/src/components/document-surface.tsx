/** @jsxImportSource react */
import { type ComponentProps } from "react"

/** A page surface: the paper a document body paints on, sized by the caller. */
export function DocumentSurface(props: ComponentProps<"div">) {
  return <div {...props} data-component="document-surface" />
}
