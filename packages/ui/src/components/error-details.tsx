/** @jsxImportSource react */
import type { ReactNode } from "react"
/** A full error in a scrollable, selectable block, above the actions that resolve it. */
export function ErrorDetails(props: { error: string; children: ReactNode }) {
  return (
    <div data-component="error-details">
      <pre data-slot="error-details-text" tabIndex={0}>
        {props.error}
      </pre>
      <div data-slot="error-details-actions">{props.children}</div>
    </div>
  )
}
