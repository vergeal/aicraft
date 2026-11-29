/** @jsxImportSource react */
import { clsx } from "clsx"
import { useEffect, useState } from "react"
import { Option } from "effect"
import { useResizeObserver } from "@aicraft/ui/react"
import { Button } from "@aicraft/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { prefersReducedMotion } from "@aicraft/ui/motion"
import { usePlugin, type DialogHandle, type SetupContext } from "@aicraft/aix/gui"
import {
  betaBuild,
  decodeEmbeddedNotes,
  sliceBetaNotes,
  visualSource,
  type BetaNote,
  type BetaNotes,
} from "./beta-notes"
import type definition from "./index"

/**
 * Shows the features and fixes this beta build carries since the commit of the build the user saw last, and remembers
 * this build as seen. Everything comes from the build itself; only the links reach the network, when clicked.
 */
export function showBetaNotes(
  ctx: SetupContext<typeof definition>,
  input: {
    readonly previous: string
    readonly previousCommit: string | undefined
    readonly markSeen: () => void
  },
) {
  const notes = Option.flatMap(decodeEmbeddedNotes(import.meta.env.AICRAFT_BETA_NOTES), (embedded) =>
    sliceBetaNotes(embedded, input.previousCommit),
  )
  input.markSeen()
  if (Option.isNone(notes)) return
  ctx.dialogs.open(
    (dialog) => (
      <DialogBetaNotes
        notes={notes.value}
        previous={input.previous}
        dialog={dialog}
        open={(href) => ctx.system.openExternal(href)}
        viewAll={() => {
          dialog.close()
          ctx.layout.settings("whats-new")
        }}
      />
    ),
    {
      replace: true,
    },
  )
}

/** What's new in beta: the listed features and fixes, and the What's new page when some are not listed. */
export function DialogBetaNotes(props: {
  notes: BetaNotes
  previous: string
  dialog: DialogHandle
  open: (href: string) => void
  viewAll: () => void
}) {
  const ctx = usePlugin<typeof definition>()
  const [fade, setFade] = useState({
    top: 0,
    bottom: 0,
  })
  const [list, setList] = useState<HTMLDivElement | null>(null)

  // The edges feather by as much as there is left to scroll, so they appear and leave without a jump.
  const measure = () => {
    if (!list) return
    setFade({
      top: Math.min(FADE, list.scrollTop),
      bottom: Math.min(FADE, list.scrollHeight - list.clientHeight - list.scrollTop),
    })
  }
  useResizeObserver(() => [list], measure)
  return (
    <Dialog fit containerClass="w-[min(calc(100vw-32px),520px)]!">
      <DialogHeader>
        <DialogTitleGroup
          title={ctx.t("beta.title")}
          description={ctx.plural("beta.since", props.notes.total, {
            build: betaBuild(props.previous),
          })}
        />
      </DialogHeader>
      <DialogBody className="min-h-0">
        <div
          ref={(el) => {
            setList(el)
          }}
          className="flex max-h-[min(calc(100vh-220px),440px)] flex-col gap-6 overflow-y-auto px-4 pb-2"
          style={{
            maskImage:
              fade.top || fade.bottom
                ? `linear-gradient(to bottom, transparent, #000 ${fade.top}px, #000 calc(100% - ${fade.bottom}px), transparent)`
                : undefined,
          }}
          onScroll={measure}
        >
          <Section title={ctx.t("beta.added")} notes={props.notes.added} open={props.open} />
          <Section title={ctx.t("beta.fixed")} notes={props.notes.fixed} open={props.open} />
        </div>
      </DialogBody>
      <DialogFooter>
        {props.notes.more && (
          <Button type="button" variant="neutral" className="-ms-2.5 me-auto" onClick={() => props.viewAll()}>
            {ctx.t("beta.viewAll")}
          </Button>
        )}
        <Button type="button" variant="submit" autoFocus onClick={() => props.dialog.close()}>
          {ctx.t("beta.done")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** How far the list's edges feather once it scrolls. */
const FADE = 24

// Every entry starts on the heading's edge; a visual sits small at the row's end, so rows keep one rhythm with or
// without one.
function Section(props: { title: string; notes: readonly BetaNote[]; open: (href: string) => void }) {
  return (
    props.notes.length > 0 && (
      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-12-medium leading-4 text-v2-text-text-muted">{props.title}</h2>
        <ul className="m-0 flex list-none flex-col gap-4 p-0">
          {props.notes.map((note) => (
            <li className="flex min-w-0 items-center gap-4">
              <div className="flex min-w-0 flex-1 flex-col gap-1 [overflow-wrap:anywhere]">
                <p className="m-0 text-[15px] leading-5 font-[500] tracking-[-0.04px] text-v2-text-text-base">
                  {note.summary}
                </p>
                <Meta note={note} open={props.open} />
              </div>
              {note.visual && <Visual visual={note.visual} label={note.description} />}
            </li>
          ))}
        </ul>
      </section>
    )
  )
}

/** What changed, drawn: the pull request's looping SVG at half size, only ever as an image, in the icon colour. */
export function Visual(props: { visual: NonNullable<BetaNote["visual"]>; label?: string }) {
  const [color, setColor] = useState<string>()
  let frame!: HTMLSpanElement

  // The theme lives on the root element's attributes; read the colour again when they change.
  useEffect(() => {
    const read = () => setColor(getComputedStyle(frame).color)
    const observer = new MutationObserver(read)
    read()
    observer.observe(document.documentElement, {
      attributes: true,
    })
    useEffect(() => {
      return () => observer.disconnect()
    }, [])
  }, [])
  return (
    <span
      ref={(el) => {
        if (el) frame = el
      }}
      className="block h-9 w-[120px] shrink-0 rounded-[6px] bg-current/[0.05] text-v2-icon-icon-base"
    >
      {color && (
        <img
          src={visualSource(props.visual, {
            color: color,
            still: prefersReducedMotion(),
          })}
          alt={props.label ?? ""}
          width="120"
          height="36"
          draggable={false}
          className="block size-full object-contain"
        />
      )}
    </span>
  )
}

/** Who made it and its pull request, quietly; `class` sets the type, the dialog's own scale by default. */
export function Meta(props: { note: BetaNote; open: (href: string) => void; className?: string }) {
  return (
    (props.note.author || props.note.pr) && (
      <div
        className={`flex min-w-0 flex-wrap items-center gap-x-1.5 ${props.className ?? "text-[13px] leading-4 font-[400] text-v2-text-text-faint"}`}
      >
        {props.note.author && (
          <span className="flex min-w-0 items-center gap-1.5">
            <Avatar name={props.note.author.name} src={props.note.author.avatar} />
            {props.note.author.name}
          </span>
        )}
        {props.note.pr &&
          (() => {
            const pr = props.note.pr
            if (!pr) return
            return (
              <>
                {props.note.author && <span aria-hidden="true">·</span>}
                <a
                  href={pr.url}
                  className="rounded-[4px] tabular-nums text-v2-text-text-faint underline-offset-2 hover:text-v2-text-text-base hover:underline focus-visible:underline focus-visible:outline-none"
                  onClick={(event) => {
                    event.preventDefault()
                    props.open(pr.url)
                  }}
                >
                  #{pr.number}
                </a>
              </>
            )
          })()}
      </div>
    )
  )
}

/** The author's initial, which the avatar fades in over once it loads; an avatar that fails leaves the initial. */
function Avatar(props: { name: string; src?: string }) {
  const [loaded, setLoaded] = useState(false)
  return (
    <span
      aria-hidden="true"
      className="relative grid size-3.5 shrink-0 place-items-center overflow-hidden rounded-full bg-v2-background-bg-layer-02 text-[8px] leading-none font-[530] text-v2-text-text-muted uppercase after:absolute after:inset-0 after:rounded-full after:shadow-[inset_0_0_0_0.5px_var(--v2-border-border-base)]"
    >
      {Array.from(props.name.trim())[0]}
      {props.src && (
        <img
          src={props.src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          className={clsx(
            "absolute inset-0 size-full object-cover opacity-0 transition-opacity duration-200 ease-out",
            {
              "opacity-100": loaded,
            },
          )}
          onLoad={() => setLoaded(true)}
        />
      )}
    </span>
  )
}
