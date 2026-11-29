/** @jsxImportSource react */
import { useMediaQuery } from "@aicraft/ui/use-media-query";

export function SessionHeaderSpacer(props: { visible: boolean }) {
  const isDesktop = useMediaQuery("(min-width: 768px)")
  return isDesktop && props.visible ? <div className="size-7 shrink-0" aria-hidden /> : null
}
