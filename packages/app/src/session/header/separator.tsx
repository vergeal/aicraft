import type { CSSProperties } from "react"
import { Slash } from "@aicraft/ui/slash"

/**
 * The slash between breadcrumb segments, with `gap` px of visible space on both sides. `before` and `after` are the
 * space the neighbouring segments already leave between their ink and this element, so the margins make up the rest.
 */
export function SessionHeaderSeparator(props: { gap: number; before: number; after: number }) {
  // Custom properties are not in React's style type, so the object is asserted as the style record it is.
  const style = {
    "--separator-gap": `${props.gap}px`,
    "--separator-before": `${props.before}px`,
    "--separator-after": `${props.after}px`,
  } as CSSProperties
  return (
    <span
      data-slot="session-title-separator"
      className="session-header-separator"
      style={style}
      aria-hidden="true"
    >
      <Slash gap={0} />
    </span>
  )
}
