/** @jsxImportSource react */
import { clsx } from "clsx"
import { useEffect, useRef, useState } from "react"
import { DragDropProvider } from "@dnd-kit/react"
import { isSortable } from "@dnd-kit/dom/sortable"
import { useSortable } from "@dnd-kit/react/sortable"
import { arrayMove } from "@/runtime/array-move"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Loader } from "@aicraft/ui/loader"
import { Tooltip } from "@aicraft/ui/tooltip"
import { prefersReducedMotion } from "@aicraft/ui/motion"
import { useLanguage } from "@/runtime/i18n/language"
import type { SessionQueueView } from "./queue"
import { cascade, Grow, queueStagger } from "./spring-height"
import "./queue-panel.css"

type QueueRow = ReturnType<SessionQueueView["rows"]>[number]

// Pullout above the composer listing the prompts queued behind the current turn. The panel is a sheet parked behind
// the input: narrower than the composer card, one fill step deeper, and its bottom tucks under it so the two stay
// attached.
export function SessionQueuePanel(props: { queue: SessionQueueView; hidden?: boolean }) {
  const language = useLanguage()
  // A removed prompt stays drawn in its slot while it closes; the last prompts stay while the emptied panel closes.
  const [shown, setShown] = useState<QueueRow[]>(() => props.queue.rows())
  const live = props.queue.rows().map((row) => row.id)
  const previousLive = useRef<QueueRow[]>(props.queue.rows())
  const listRef = useRef<HTMLDivElement | null>(null)
  const stopCascade = useRef<(() => void) | undefined>(undefined)
  const appearing = useRef(new Set<string>())

  const open = !props.hidden && live.length > 0
  const count = open ? live.length : shown.length

  // An in-place edit or reorder keeps the row count: a row whose ID it replaced swaps in place rather than closing,
  // while a row that was already closing keeps closing until its exit completes.
  useEffect(() => {
    const next = props.queue.rows()
    const prevLive = previousLive.current
    previousLive.current = next
    if (next.length === 0) return
    const swap = next.length === prevLive.length && prevLive.length > 0
    if (!swap && prevLive.length > 0 && !props.hidden)
      next.forEach((row) => {
        if (!prevLive.some((item) => item.id === row.id)) appearing.current.add(row.id)
      })
    setShown((current) => {
      const kept = current.filter(
        (row) => !swap || next.some((item) => item.id === row.id) || !prevLive.some((item) => item.id === row.id),
      )
      return keepLeaving(kept, next)
    })
  }, [props.queue, props.hidden])

  // When the panel opens with prompts already queued, such as after a dock closes, its rows can cascade in.
  const wasOpen = useRef<boolean | undefined>(undefined)
  useEffect(() => {
    stopCascade.current?.()
    stopCascade.current = undefined
    const was = wasOpen.current
    wasOpen.current = open
    const step = queueStagger()
    if (!open || was !== false || step <= 0 || prefersReducedMotion()) return
    queueMicrotask(() => {
      if (!listRef.current) return
      stopCascade.current = cascade(
        [...listRef.current.querySelectorAll<HTMLElement>('[data-component="session-queue-row"]')],
        step,
      )
    })
  }, [open])
  useEffect(
    () => () => {
      stopCascade.current?.()
    },
    [],
  )

  return (
    <Grow when={open} fade className="relative z-0" onClosed={() => setShown(props.queue.rows())}>
      {/* A sheet parked behind the input: one step narrower than the composer on both sides, one step deeper in fill,
          and its own card corner instead of the composer's, so the two read as stacked surfaces rather than one
          capsule. The bottom still tucks under the composer card so the pair stays attached. */}
      <div
        data-component="session-queue-panel"
        inert={!open}
        className="relative z-0 -mb-3 mx-4 rounded-[12px] bg-v2-background-bg-layer-01 px-1.5 pt-2 pb-3 shadow-[inset_0_0_0_0.5px_var(--v2-border-border-base)]"
      >
        <Grow when={count > 3} fade>
          <div
            data-slot="session-queue-heading"
            className="flex h-6 shrink-0 items-center px-2 text-[12px] font-medium leading-[var(--line-height-compact)] text-v2-text-text-muted tabular-nums"
          >
            {language.plural("session.queue.count", count)}
          </div>
        </Grow>
        {/* Rows drag within the list; the list itself is the drag's scroll container, so a long queue autoscrolls. */}
        <div ref={listRef} data-slot="session-queue-list" className="mb-1.5 flex flex-col">
          <DragDropProvider
            onDragEnd={(event) => {
              const source = event.operation.source
              if (event.canceled || !source || !isSortable(source)) return
              if (source.initialIndex === source.index) return
              void props.queue.reorder(arrayMove(live, source.initialIndex, source.index))
            }}
          >
            {/* Keyed on row IDs so store updates move row elements instead of remounting them, which would kill an
                in-flight drag. */}
            <div
              data-scrollable={count > 4 ? "" : undefined}
              className={clsx("flex flex-col", {
                "max-h-[148px] overflow-y-auto": count > 4,
              })}
              style={{
                maskImage:
                  count > 4
                    ? "linear-gradient(to bottom, transparent, black 8px, black calc(100% - 12px), transparent)"
                    : undefined,
              }}
            >
              {/* Four 32px rows, their hairlines, and half a row hint at more queued prompts. */}
              {shown.map((row) => (
                <Grow
                  key={row.id}
                  when={!open || live.includes(row.id)}
                  appear={appearing.current.delete(row.id)}
                  fade
                  onClosed={() => setShown((rows) => rows.filter((item) => item.id !== row.id))}
                >
                  <SessionQueueRow queue={props.queue} id={row.id} index={live.indexOf(row.id)} />
                </Grow>
              ))}
            </div>
          </DragDropProvider>
        </div>
      </div>
    </Grow>
  )
}

function keepLeaving<T extends { id: string }>(previous: T[], next: T[]) {
  const rows = [...next]
  previous.forEach((row, index) => {
    if (rows.some((item) => item.id === row.id)) return
    const before = previous.slice(0, index).findLast((item) => rows.some((entry) => entry.id === item.id))
    const at = before ? rows.findIndex((item) => item.id === before.id) + 1 : 0
    rows.splice(at, 0, row)
  })
  return rows
}

function SessionQueueRow(props: { queue: SessionQueueView; id: string; index: number }) {
  const language = useLanguage()
  // The row's data comes from the live list every render, so an edit shows in place and a removed row stops rendering.
  const row = props.queue.rows().find((entry) => entry.id === props.id)
  const leaving = props.index < 0
  const editing = props.queue.editing() === props.id
  // While the turn is stopped the queue stays parked, so the first prompt shows its actions without hover and its label
  // reads Send: that is how a parked queue resumes.
  const active = !props.queue.working() && props.index === 0
  const sortable = useSortable({
    id: props.id,
    index: props.index,
    disabled: props.queue.busy() || leaving,
  })

  // Not keyed: the queue rebuilds every row object whenever it changes, and a keyed row would remount, tooltips and all,
  // each time a prompt is added or the server confirms one.
  if (!row) return null
  return (
    <div
      ref={sortable.ref}
      data-component={leaving ? undefined : "session-queue-row"}
      data-leaving={leaving || undefined}
      aria-busy={leaving ? undefined : row.pending}
      className={clsx("group/queue-row relative flex h-8 shrink-0 items-center gap-0.5 rounded-[6px] transition-colors", {
        "hover:bg-v2-overlay-simple-overlay-hover": !editing && !row.pending,
        "bg-v2-overlay-simple-overlay-hover": editing,
        "opacity-60": sortable.isDragSource,
      })}
    >
      {/* A 28px handle, centred so its dots land on the composer's text column: the queue reads as one list under the
          input instead of a second, deeper-indented list. */}
      <button
        ref={sortable.handleRef}
        type="button"
        className="grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded-[6px] text-v2-icon-icon-faint outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-v2-border-border-focus active:cursor-grabbing"
        aria-label={language.t("session.queue.reorder")}
      >
        <span aria-hidden="true" className="grid grid-cols-2 gap-x-[2px] gap-y-[2px]">
          {Array.from({
            length: 6,
          }).map((_, index) => (
            <span key={index} className="size-[2px] rounded-full bg-current" />
          ))}
        </span>
      </button>
      {/* The row shows the prompt it holds and doubles as its edit control: the transcript bubble is below the work it
          waits behind, often off screen, so a row without the text reads as empty. */}
      <button
        type="button"
        data-action="session-queue-edit"
        aria-disabled={row.pending}
        aria-label={language.t("session.queue.edit")}
        dir="auto"
        className={clsx(
          "flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-[6px] pe-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-v2-border-border-focus",
          {
            "text-v2-text-text-faint": editing || row.pending,
            "cursor-progress": row.pending,
            "cursor-pointer text-v2-text-text-base": !editing && !row.pending,
          },
        )}
        onClick={() => props.queue.edit(props.id)}
      >
        <span
          data-slot="session-queue-row-label"
          className="min-w-0 truncate text-[13px] font-[400] leading-[var(--line-height-compact)]"
        >
          {row.text || (row.attachments ? language.plural("session.queue.attachments", row.attachments) : "")}
        </span>
        {row.attachments && row.text && (
          <span className="shrink-0 whitespace-nowrap text-[12px] font-[400] leading-[var(--line-height-tight)] tabular-nums text-v2-text-text-faint">
            {language.plural("session.queue.attachmentsBadge", row.attachments)}
          </span>
        )}
      </button>
      <div
        data-slot="session-queue-actions"
        className={clsx("flex shrink-0 items-center gap-0.5 pe-0.5", {
          "opacity-0 focus-within:opacity-100 group-hover/queue-row:opacity-100 [@media(hover:none)]:opacity-100":
            !active && !editing && !row.pending,
          "pointer-events-none": props.queue.busy() || leaving,
        })}
      >
        {row.pending && <Loader className="size-3.5 text-v2-text-text-faint" />}
        {!editing && !row.pending && (
          <>
            <Tooltip
              placement="top"
              value={props.queue.working() ? language.t("session.queue.steerTooltip") : language.t("session.queue.send")}
            >
              <IconButton
                data-action="session-queue-steer"
                type="button"
                size="large"
                variant="ghost-muted"
                icon={<Icon name="arrow-up" />}
                disabled={props.queue.busy()}
                aria-label={props.queue.working() ? language.t("session.queue.steer") : language.t("session.queue.send")}
                onClick={() => void props.queue.steer(props.id)}
              />
            </Tooltip>
            <Tooltip placement="top" value={language.t("session.queue.undo")}>
              <IconButton
                data-action="session-queue-undo"
                type="button"
                size="large"
                variant="ghost-muted"
                icon={<Icon name="outline-undo" />}
                disabled={props.queue.busy()}
                aria-label={language.t("session.queue.undo")}
                onClick={() => props.queue.undo(props.id)}
              />
            </Tooltip>
          </>
        )}
        {!row.pending && (
          <Tooltip placement="top" value={language.t("session.queue.remove")}>
            <IconButton
              data-action="session-queue-remove"
              type="button"
              size="large"
              variant="ghost-muted"
              icon={<Icon name="outline-xmark" />}
              disabled={props.queue.busy()}
              aria-label={language.t("session.queue.remove")}
              onClick={() => void props.queue.remove(props.id)}
            />
          </Tooltip>
        )}
      </div>
    </div>
  )
}
