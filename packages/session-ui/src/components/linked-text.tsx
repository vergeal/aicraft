/** @jsxImportSource react */
import { useMemo } from "react"
import { linkSegments } from "./link-segments"

/** Plain text with every http(s) URL rendered as a link that opens outside the app. */
export function LinkedText(props: { text: string }) {
  const segments = useMemo(() => linkSegments(props.text), [props.text])
  return segments.map((segment, index) =>
    segment.href ? (
      <a key={index} data-slot="linked-text-link" href={segment.href} target="_blank" rel="noopener noreferrer">
        {segment.text}
      </a>
    ) : (
      segment.text
    ),
  )
}
