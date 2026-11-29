/** @jsxImportSource react */
import { clsx } from "clsx"
import { useEffect, useMemo } from "react"
import { DragDropProvider, PointerSensor } from "@dnd-kit/solid"
import { isSortable, useSortable } from "@dnd-kit/solid/sortable"
import { AutoScroller, Feedback, PointerActivationConstraints } from "@dnd-kit/dom"
import { RestrictToVerticalAxis } from "@dnd-kit/abstract/modifiers"
import { RestrictToElement } from "@dnd-kit/dom/modifiers"
import { arrayMove } from "@/runtime/array-move"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Loader } from "@aicraft/ui/loader"
import { Tooltip } from "@aicraft/ui/tooltip"
import { prefersReducedMotion } from "@aicraft/ui/motion"
import { useLanguage } from "@/runtime/i18n/language"
import type { SessionQueueView } from "./queue"
import { cascade, Grow, queueStagger } from "./spring-height"
type QueueRow = ReturnType<SessionQueueView["rows"]>[number]

// Pullout above the composer listing the prompts queued behind the current
// turn. The panel is a sheet parked behind the input: narrower than the
// composer card, one fill step deeper, and its bottom tucks under it so the
// two stay attached.
export function SessionQueuePanel(props: { queue: SessionQueueView; hidden?: boolean }) {
  const language = useLanguage()
  // A removed prompt stays drawn in its slot while it closes; the last prompts stay while the emptied panel closes.
  const [shown, setShown] = createSignal(props.queue.rows())
  const live = useMemo(() => props.queue.rows().map((row) => row.id), [])
  const appearing = new Set<string>()
  let lastLive = props.queue.rows()
  const open = () => !props.hidden && live.length > 0
  const count = () => (open() ? live.length : shown.length)
  let listRef!: HTMLDivElement
  useEffect(
    on(
      () => props.queue.rows(),
      (next) => {
        const prevLive = lastLive
        lastLive = next
        if (next.length === 0) return

        // An in-place edit or reorder keeps the row count: a row whose ID it replaced swaps in place rather than closing,
        // while a row that was already closing keeps closing until its exit completes.
        const swap = next.length === prevLive.length && prevLive.length > 0
        if (!swap && prevLive.length > 0 && !props.hidden)
          next.forEach((row) => !prevLive.some((item) => item.id === row.id) && appearing.add(row.id))
        const kept = shown.filter(
          (row) => !swap || next.some((item) => item.id === row.id) || !prevLive.some((item) => item.id === row.id),
        )
        setShown(keepLeaving(kept, next))
      },
      {
        defer: true,
      },
    ),
  )

  // When the panel opens with prompts already queued, such as after a dock closes, its rows can cascade in.
  let stopCascade: (() => void) | undefined
  useEffect(
    on(
      open,
      (now, was) => {
        stopCascade?.()
        stopCascade = undefined
        const step = queueStagger()
        if (!now || was !== false || step <= 0 || prefersReducedMotion()) return
        queueMicrotask(() => {
          if (!open()) return
          stopCascade = cascade(
            [...listRef.querySelectorAll<HTMLElement>('[data-component="session-queue-row"]')],
            step,
          )
        })
      },
      {
        defer: true,
      },
    ),
  )
  useEffect(() => {
    return () => stopCascade?.()
  }, [])
  return (
    <Grow when={open()} fade className="relative z-0" onClosed={() => setShown(props.queue.rows())}>
      {/* A sheet parked behind the input: one step narrower than the composer on both sides, one step deeper in fill,
          and its own card corner instead of the composer's, so the two read as stacked surfaces rather than one capsule.
          The bottom still tucks under the composer card so the pair stays attached. */}
      <div
        data-component="session-queue-panel"
        inert={!open()}
        className="relative z-0 -mb-3 mx-4 rounded-[12px] bg-v2-background-bg-layer-01 px-1.5 pt-2 pb-3 shadow-[inset_0_0_0_0.5px_var(--v2-border-border-base)]"
      >
        <Grow when={count() > 3} fade>
          <div
            data-slot="session-queue-heading"
            className="flex h-6 shrink-0 items-center px-2 text-[12px] font-medium leading-[var(--line-height-compact)] text-v2-text-text-muted tabular-nums"
          >
            {language.plural("session.queue.count", count())}
          </div>
        </Grow>
        <DragDropProvider
          sensors={(defaults) => [
            ...defaults.filter((sensor) => sensor !== PointerSensor),
            PointerSensor.configure({
              activationConstraints: [
                new PointerActivationConstraints.Distance({
                  value: 4,
                }),
              ],
            }),
          ]}
          modifiers={[
            RestrictToVerticalAxis,
            RestrictToElement.configure({
              element: () => listRef,
            }),
          ]}
          plugins={(defaults) => [
            ...defaults.filter((plugin) => plugin !== AutoScroller && plugin !== Feedback),
            AutoScroller.configure({
              acceleration: 8,
              threshold: {
                x: 0,
                y: 0.05,
              },
            }),
            Feedback.configure({
              dropAnimation: null,
            }),
          ]}
          onDragEnd={(event) => {
            const source = event.operation.source
            if (event.canceled || !isSortable(source)) return
            if (source.initialIndex === source.index) return
            void props.queue.reorder(arrayMove(live, source.initialIndex, source.index))
          }}
        >
          {/* Keyed on row IDs so store updates move row elements instead of
              remounting them, which would kill an in-flight drag. */}
          {/* Four 32px rows, their hairlines, and half a row hint at more queued prompts. */}
          <div
            ref={(el) => { if (el) listRef = el }}
            data-slot="session-queue-list"
            data-scrollable={count() > 4 ? "" : undefined}
            className="mb-1.5 flex flex-col"
            className={clsx({
              "max-h-[148px] overflow-y-auto": count() > 4,
            })}
            style={{
              "mask-image":
                count() > 4
                  ? "linear-gradient(to bottom, transparent, black 8px, black calc(100% - 12px), transparent)"
                  : undefined,
            }}
          >
            {shown
              .map((row) => row.id)
              .map((id) => (
                <Grow
                  when={!open() || live.includes(id)}
                  appear={appearing.delete(id)}
                  fade
                  onClosed={() => setShown((rows) => rows.filter((row) => row.id !== id))}
                >
                  <SessionQueueRow queue={props.queue} id={id} index={live.indexOf(id)} />
                </Grow>
              ))}
          </div>
        </DragDropProvider>
      </div>
    </Grow>
  )
}
function keepLeaving<
  T extends {
    id: string
  },
>(previous: T[], next: T[]) {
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
  const row = useMemo((last?: QueueRow) => props.queue.rows().find((entry) => entry.id === props.id) ?? last, [])
  const leaving = () => props.index < 0
  const editing = () => props.queue.editing() === props.id
  // While the turn is stopped the queue stays parked, so the first prompt
  // shows its actions without hover and its label reads Send: that is how a
  // parked queue resumes.
  const active = () => !props.queue.working() && props.index === 0
  const sortable = useSortable({
    get id() {
      return props.id
    },
    get index() {
      return props.index
    },
    get disabled() {
      return props.queue.busy() || leaving()
    },
  })

  // Not keyed: the queue rebuilds every row object whenever it changes, and a keyed row would remount, tooltips and
  // all, each time a prompt is added or the server confirms one.
  return (
    row && (
      <div
        ref={sortable.ref}
        data-component={leaving() ? undefined : "session-queue-row"}
        data-leaving={leaving() || undefined}
        aria-busy={leaving() ? undefined : row.pending}
        className="group/queue-row relative flex h-8 shrink-0 items-center gap-0.5 rounded-[6px] transition-colors"
        className={clsx({
          "hover:bg-v2-overlay-simple-overlay-hover": !editing() && !row.pending,
          "bg-v2-overlay-simple-overlay-hover": editing(),
          "opacity-60": sortable.isDragSource(),
        })}
      >
        {/* A 28px handle, centred so its dots land on the composer's text column: the queue reads as one list under
              the input instead of a second, deeper-indented list. */}
        <button
          ref={sortable.handleRef}
          type="button"
          className="grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded-[6px] text-v2-icon-icon-faint outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-v2-border-border-focus active:cursor-grabbing"
          aria-label={language.t("session.queue.reorder")}
        >
          <span aria-hidden="true" className="grid grid-cols-2 gap-x-[2px] gap-y-[2px]">
            {Array.from({
              length: 6,
            }).map(() => (
              <span className="size-[2px] rounded-full bg-current" />
            ))}
          </span>
        </button>
        {/* The row shows the prompt it holds and doubles as its edit control: the transcript bubble is below the
              work it waits behind, often off screen, so a row without the text reads as empty. */}
        <button
          type="button"
          data-action="session-queue-edit"
          aria-disabled={row.pending}
          aria-label={language.t("session.queue.edit")}
          dir="auto"
          className="flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-[6px] pe-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-v2-border-border-focus"
          className={clsx({
            "text-v2-text-text-faint": editing() || row.pending,
            "cursor-progress": row.pending,
            "cursor-pointer text-v2-text-text-base": !editing() && !row.pending,
          })}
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
          className="flex shrink-0 items-center gap-0.5 pe-0.5"
          className={clsx({
            "opacity-0 focus-within:opacity-100 group-hover/queue-row:opacity-100 [@media(hover:none)]:opacity-100":
              !active() && !editing() && !row.pending,
            "pointer-events-none": props.queue.busy() || leaving(),
          })}
        >
          {row.pending && <Loader className="size-3.5 text-v2-text-text-faint" />}
          {!editing() && !row.pending && (
            <>
              <Tooltip
                placement="top"
                value={
                  props.queue.working() ? language.t("session.queue.steerTooltip") : language.t("session.queue.send")
                }
              >
                <IconButton
                  data-action="session-queue-steer"
                  type="button"
                  size="large"
                  variant="ghost-muted"
                  icon={<Icon name="arrow-up" />}
                  disabled={props.queue.busy()}
                  aria-label={
                    props.queue.working() ? language.t("session.queue.steer") : language.t("session.queue.send")
                  }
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
  )
}
