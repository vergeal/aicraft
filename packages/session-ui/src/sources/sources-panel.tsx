/** @jsxImportSource react */
import { useI18n } from "@aicraft/ui/context/i18n"
import { Icon } from "@aicraft/ui/icon"
import { frameLoop, prefersReducedMotion, Spring } from "@aicraft/ui/motion"
import { useEffect, useRef, useState } from "react"
import { sourcesExpand, type SiteIconMode } from "./experiment"
import { SiteIcon } from "./site-icon"
import type { SourceResult, SourceStep, TurnSources } from "./sources"
import "./sources.css"

/** A turn's searches and opened pages in the order they ran. `onOpen` opens a result's or page's URL. */
export function SourcesPanel(props: { sources: TurnSources; icons: SiteIconMode; onOpen: (url: string) => void }) {
  return (
    <div data-component="sources-panel">
      {props.sources.steps.map((step) =>
        step.type === "search" ? (
          <SearchStep key={`search:${step.query}`} step={step} icons={props.icons} onOpen={props.onOpen} />
        ) : (
          <FetchStep key={`fetch:${step.url}`} step={step} onOpen={props.onOpen} />
        ),
      )}
    </div>
  )
}

function SearchStep(props: {
  step: Extract<
    SourceStep,
    {
      type: "search"
    }
  >
  icons: SiteIconMode
  onOpen: (url: string) => void
}) {
  const i18n = useI18n()
  const [state, setState] = useState({ open: false, mounted: false })
  const expandable = props.step.results.length > 0
  const region = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const stop = useRef<(() => void) | undefined>(undefined)
  // Height follows one spring; opening again mid-close keeps its velocity.
  const spring = useRef(new Spring(0))
  useEffect(() => () => stop.current?.(), [])

  const toggle = () => {
    const open = !state.open
    setState({ open, mounted: true })
    const el = region.current
    const content = list.current
    if (!el || !content) return
    // Layout is read once per toggle, never per frame: the results' height, now that they render, and where a
    // resting region starts from. A moving one starts from its spring.
    const height = open ? content.offsetHeight : 0
    const animation = spring.current
    if (!stop.current) animation.snap(el.offsetHeight)
    stop.current?.()
    stop.current = undefined
    if (prefersReducedMotion()) {
      animation.snap(height)
      el.style.height = open ? "" : "0px"
      if (open) fadeIn(content)
      if (!open) setState({ open, mounted: false })
      return
    }
    const options = sourcesExpand()
    animation.omega = (2 * Math.PI) / options.duration
    animation.zeta = 1 - options.bounce
    animation.set(height)
    el.dataset.moving = ""
    stop.current = frameLoop.add((dt) => {
      el.style.height = `${animation.step(dt)}px`
      if (!animation.resting) return true
      delete el.dataset.moving
      el.style.height = open ? "" : "0px"
      stop.current = undefined
      if (!open) setState({ open, mounted: false })
      return false
    })
  }
  return (
    <div data-slot="sources-step" data-open={state.open ? "" : undefined}>
      <button
        type="button"
        data-slot="sources-step-row"
        aria-expanded={expandable ? state.open : undefined}
        disabled={!expandable}
        onClick={toggle}
      >
        <span data-slot="sources-step-icon">
          <Icon name="magnifying-glass" size="small" />
        </span>
        <span data-slot="sources-step-text">
          <span data-slot="sources-step-label">
            {i18n.t(props.step.status === "error" ? "ui.sources.searchFailed" : "ui.sources.searched")}
          </span>
          <span data-slot="sources-step-detail">{props.step.query}</span>
          {props.step.error && <span data-slot="sources-step-error">{props.step.error}</span>}
        </span>
        {props.step.status === "completed" && (
          <span data-slot="sources-step-count" data-empty={expandable ? undefined : ""}>
            {expandable ? props.step.results.length : i18n.t("ui.sources.noResults")}
          </span>
        )}
      </button>
      <div ref={region} data-slot="sources-step-results" style={{ height: "0px" }}>
        <div ref={list} data-slot="sources-step-list">
          {state.mounted &&
            props.step.results.map((result) => (
              <ResultRow key={result.url} result={result} icons={props.icons} onOpen={props.onOpen} />
            ))}
        </div>
      </div>
    </div>
  )
}

function ResultRow(props: { result: SourceResult; icons: SiteIconMode; onOpen: (url: string) => void }) {
  return (
    <a
      data-slot="sources-result"
      href={props.result.url}
      title={props.result.url}
      onClick={(event) => {
        event.preventDefault()
        props.onOpen(props.result.url)
      }}
    >
      <SiteIcon site={props.result.site} host={props.result.host} mode={props.icons} />
      <span data-slot="sources-result-text">
        <span data-slot="sources-result-title">{props.result.title ?? props.result.url}</span>
        <span data-slot="sources-result-site">{props.result.site}</span>
      </span>
    </a>
  )
}

function FetchStep(props: {
  step: Extract<
    SourceStep,
    {
      type: "fetch"
    }
  >
  onOpen: (url: string) => void
}) {
  const i18n = useI18n()
  return (
    <div data-slot="sources-step">
      <a
        data-slot="sources-step-row"
        href={props.step.url}
        title={props.step.url}
        onClick={(event) => {
          event.preventDefault()
          props.onOpen(props.step.url)
        }}
      >
        <span data-slot="sources-step-icon">
          <Icon name="window-cursor" size="small" />
        </span>
        <span data-slot="sources-step-text">
          <span data-slot="sources-step-label">
            {i18n.t(props.step.status === "error" ? "ui.sources.openFailed" : "ui.sources.opened")}
          </span>
          <span data-slot="sources-step-detail">
            {props.step.site}
            <span data-slot="sources-step-path">{props.step.path}</span>
          </span>
          {props.step.error && <span data-slot="sources-step-error">{props.step.error}</span>}
        </span>
      </a>
    </div>
  )
}

// Reduced motion trades the height for a short fade.
function fadeIn(el: HTMLElement) {
  const animation = Spring.fromDuration(0, {
    duration: 0.15,
    bounce: 0,
  })
  animation.set(1)
  el.style.opacity = "0"
  frameLoop.add((dt) => {
    el.style.opacity = String(animation.step(dt))
    if (!animation.resting) return true
    el.style.opacity = ""
    return false
  })
}
