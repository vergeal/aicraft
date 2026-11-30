/** @jsxImportSource react */
import { useI18n } from "@aicraft/ui/context/i18n"
import { Icon } from "@aicraft/ui/icon"
import { frameLoop, prefersReducedMotion, Spring } from "@aicraft/ui/motion"
import { useEffect, useMemo, useRef } from "react"
import { sourcesFade, type SiteIconMode } from "./experiment"
import { SiteIcon } from "./site-icon"
import type { TurnSources } from "./sources"
import "./sources.css"
/**
 * "N sources" under a reply, with the first three sites stacked. `appear` fades it in, for a turn that finished while
 * it was on screen; a turn that was already done shows it at rest.
 */
export function SourcesChip(props: { sources: TurnSources; icons: SiteIconMode; appear: boolean; onOpen: () => void }) {
  const i18n = useI18n()
  const button = useRef<HTMLButtonElement>(null)
  const sites = useMemo(
    () =>
      props.sources.sources
        .filter((source, index, all) => all.findIndex((item) => item.site === source.site) === index)
        .slice(0, 3),
    [props.sources.sources],
  )
  // The fade follows the element rather than the first mount: `appear` turns true when the turn finishes, and the chip
  // may have been rendered before that.
  useEffect(() => {
    if (!props.appear) return
    const el = button.current
    if (!el) return
    const spring = Spring.fromDuration(
      0,
      prefersReducedMotion()
        ? {
            duration: 0.15,
            bounce: 0,
          }
        : sourcesFade(),
    )
    spring.set(1)
    el.style.opacity = "0"
    return frameLoop.add((dt) => {
      el.style.opacity = String(spring.step(dt))
      if (!spring.resting) return true
      el.style.opacity = ""
      return false
    })
  }, [props.appear])
  return (
    <button ref={button} type="button" data-component="sources-chip" onClick={() => props.onOpen()}>
      <span data-slot="sources-chip-icons">
        {props.sources.sources.length > 0 ? (
          sites.map((source) => <SiteIcon key={source.site} site={source.site} host={source.host} mode={props.icons} />)
        ) : (
          <Icon name="globe" size="small" />
        )}
      </span>
      <span data-slot="sources-chip-label">
        {props.sources.sources.length > 0
          ? i18n.plural("ui.sources.count", props.sources.sources.length)
          : i18n.t("ui.sources.none")}
      </span>
    </button>
  )
}
