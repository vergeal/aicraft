import { useState } from "react"
import { Icon } from "@aicraft/ui/icon"
/** @jsxImportSource react */
/**
 * A page's icon, or the globe while it has none or its image fails to decode. Clicks pass through to what holds it, so
 * the address field focuses from its icon too.
 */
export function PageIcon(props: { icon: string | undefined; className?: string }) {
  // The icon that failed; a new icon for the page is tried again.
  const [broken, setBroken] = useState<string>()
  return (props.icon !== broken ? props.icon : undefined) ? (
    <img
      src={props.icon !== broken ? props.icon : undefined}
      alt=""
      className="pointer-events-none size-4 shrink-0 object-contain"
      onError={() => setBroken(props.icon !== broken ? props.icon : undefined)}
    />
  ) : (
    <Icon name="outline-globe" className={`pointer-events-none size-4 shrink-0 ${props.className ?? ""}`} />
  )
}
