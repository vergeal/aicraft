/** @jsxImportSource react */
import { useEffect, useState } from "react"
import { Option } from "effect"
import { Button } from "@aicraft/ui/button"
import { useMediaQuery } from "@aicraft/ui/use-media-query"
import { usePlugin } from "@aicraft/aix/gui"
import { Meta, Visual } from "./beta-dialog"
import { allBetaNotes, betaHistory, decodeEmbeddedNotes, type BetaNote, type EmbeddedNotes } from "./beta-notes"
import type definition from "./index"

/** Settings > What's new in beta: every change this build carries, in the host's settings list markup. */
export default function BetaNotesPage() {
  const ctx = usePlugin<typeof definition>()
  return (
    <BetaNotesView
      embedded={Option.getOrUndefined(decodeEmbeddedNotes(import.meta.env.AICRAFT_BETA_NOTES))}
      open={(href) => ctx.system.openExternal(href)}
    />
  )
}
export function BetaNotesView(props: { embedded: EmbeddedNotes | undefined; open: (href: string) => void }) {
  const ctx = usePlugin<typeof definition>()
  // Below 640px a row's control slot wraps under its title, so narrow windows leave the visuals to the dialog.
  const wide = useMediaQuery("(min-width: 640px)")
  const watch = createWatch()
  return (
    props.embedded &&
    (() => {
      const notes = allBetaNotes(props.embedded)
      return (
        <>
          <div className="settings-tab-header">
            <div className="settings-tab-header-row">
              <div className="flex min-w-0 flex-col gap-1">
                <h2 className="settings-tab-title">{ctx.t("beta.title")}</h2>
                <span className="text-11-regular text-v2-text-text-muted">{ctx.t("beta.page.description")}</span>
              </div>
              <div className="settings-tab-header-actions">
                <Button
                  type="button"
                  variant="ghost-muted"
                  className="whitespace-nowrap"
                  onClick={() => props.open(betaHistory(props.embedded!))}
                >
                  {ctx.t("beta.github")}
                </Button>
              </div>
            </div>
          </div>
          <div className="settings-tab-body settings-tab-body--sectioned">
            <Notes title={ctx.t("beta.added")} notes={notes.added} open={props.open} wide={wide} watch={watch} />
            <Notes title={ctx.t("beta.fixed")} notes={notes.fixed} open={props.open} wide={wide} watch={watch} />
          </div>
        </>
      )
    })()
  )
}
type Watch = (element: Element, inView: (value: boolean) => void) => () => void
function Notes(props: {
  title: string
  notes: readonly BetaNote[]
  open: (href: string) => void
  wide: boolean
  watch: Watch
}) {
  return (
    props.notes.length > 0 && (
      <section className="settings-section" aria-label={props.title}>
        <h3 className="settings-section-title">{props.title}</h3>
        <div data-component="settings-list" data-variant="catalog">
          {props.notes.map((note) => (
            <div data-component="settings-row">
              <div data-slot="settings-row-copy">
                <div data-slot="settings-row-title" className="[overflow-wrap:anywhere]">
                  {note.summary}
                </div>
                {(note.author || note.pr) && (
                  <div data-slot="settings-row-description">
                    <Meta note={note} open={props.open} />
                  </div>
                )}
              </div>
              {props.wide && note.visual && (
                <RowVisual visual={props.wide && note.visual} label={note.description} watch={props.watch} />
              )}
            </div>
          ))}
        </div>
      </section>
    )
  )
}

/** A row's visual in its control slot, mounted only while the row is near the viewport so off-screen loops stop. */
function RowVisual(props: { visual: NonNullable<BetaNote["visual"]>; label?: string; watch: Watch }) {
  const [visible, setVisible] = useState(false)
  let slot!: HTMLDivElement
  useEffect(
    () =>
      useEffect(() => {
        return props.watch(slot, setVisible)
      }, []),
    [],
  )
  return (
    // Inline, so the host's unlayered control-slot width cannot collapse the space before the visual mounts.
    <div
      ref={(el) => {
        if (el) slot = el
      }}
      data-slot="settings-row-control"
      style={{
        width: "120px",
        height: "36px",
      }}
    >
      {visible && <Visual visual={props.visual} label={props.label} />}
    </div>
  )
}

/** One IntersectionObserver for every row on the page; each watched element hears when it nears or leaves the viewport. */
function createWatch(): Watch {
  const rows = new Map<Element, (value: boolean) => void>()
  const observer = new IntersectionObserver(
    (entries) => entries.forEach((entry) => rows.get(entry.target)?.(entry.isIntersecting)),
    {
      rootMargin: "200px 0px",
    },
  )
  useEffect(() => {
    return () => observer.disconnect()
  }, [])
  return (element, inView) => {
    rows.set(element, inView)
    observer.observe(element)
    return () => {
      rows.delete(element)
      observer.unobserve(element)
    }
  }
}
