/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import * as Popover from "@radix-ui/react-popover"
import { Badge } from "@aicraft/ui/badge"
import { MenuScroll } from "@aicraft/ui/menu-scroll"
import { useEffect, useMemo, useRef, useState } from "react"
import { useLanguage } from "@/runtime/i18n/language"
import { useComposerLaneAlignment } from "./composer-lane"
import { currentTodo, type Todo, type TodoStatus } from "./todos"
import "./todo-pill.css"

// The agent's plan as one capsule in the composer lane, beside the background activity capsule: the todo in hand,
// opening a popover with the whole list.
export function SessionTodoPill(props: { todos: readonly Todo[]; defaultOpen?: boolean }) {
  const language = useLanguage()
  const alignment = useComposerLaneAlignment()
  const [open, setOpen] = useState(props.defaultOpen ?? false)
  const done = useMemo(() => props.todos.filter((todo) => todo.status === "completed").length, [props.todos])
  const current = useMemo(() => currentTodo(props.todos), [props.todos])
  // The pill names the first todo in progress and counts the others running beside it.
  const more = Math.max(0, props.todos.filter((todo) => todo.status === "in_progress").length - 1)
  const label = language.plural("session.todo.label", props.todos.length, {
    done: String(done),
  })
  return (
    // Sits beside the activity capsule, on the side away from the lane's aligned edge.
    <div
      data-component="session-todo-pill"
      className={clsx("flex min-w-0 shrink", {
        "-order-1": alignment === "end",
        "order-1": alignment !== "end",
      })}
    >
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            data-slot="session-todo-pill"
            data-composer-pill
            aria-label={label}
            className="pointer-events-auto flex h-7 min-w-0 max-w-full items-center gap-2 rounded-[12px] border-[0.5px] border-v2-border-border-muted ps-2.5 pe-2.5 text-[15px] font-[400] leading-text-compact tracking-[-0.04px] whitespace-nowrap text-v2-text-text-base shadow-[var(--v2-elevation-raised)] outline-none"
          >
            {current && (
              <>
                <TodoGlyph status={current.status} />
                <span dir="auto" className="min-w-0 max-w-[260px] truncate">
                  {current.content}
                </span>
              </>
            )}
            {more > 0 && (
              <Badge data-slot="session-todo-more" dir="ltr" className="shrink-0">
                {language.t("session.todo.moreInProgress", {
                  count: String(more),
                })}
              </Badge>
            )}
          </button>
        </Popover.Trigger>
        {createPortal(
          <Popover.Content
            data-slot="session-todo-panel"
            data-composer-pill-panel
            aria-label={label}
            side="top"
            align="start"
            sideOffset={8}
            className="outline-none"
          >
            <div className="flex items-center gap-2 px-2 pt-1 pb-1.5">
              <span className="flex-1 text-[12px] font-[530] uppercase leading-[var(--line-height-tight)] tracking-[0.05px] text-v2-text-text-muted">
                {language.t("session.todo.title")}
              </span>
              <span className="text-[12px] tabular-nums leading-[var(--line-height-tight)] text-v2-text-text-faint">
                {language.t("session.todo.progress", {
                  done: String(done),
                  total: String(props.todos.length),
                })}
              </span>
            </div>
            <TodoList todos={props.todos} />
          </Popover.Content>,
          document.body,
        )}
      </Popover.Root>
    </div>
  )
}
function TodoList(props: { todos: readonly Todo[] }) {
  const list = useRef<HTMLDivElement | null>(null)
  const inProgress = props.todos.findIndex((todo) => todo.status === "in_progress")

  // Keep the todo in progress in view as the plan advances.
  useEffect(() => {
    if (inProgress < 0 || !list.current) return
    list.current.querySelectorAll('[data-slot="session-todo-row"]')[inProgress]?.scrollIntoView({
      block: "nearest",
    })
  }, [inProgress])
  return (
    <MenuScroll
      data-slot="session-todo-list"
      className="max-h-[232px]"
      viewportClass="p-1"
      viewportRef={(element) => {
        list.current = element
      }}
    >
      {props.todos.map((todo) => (
        <div
          key={todo.content}
          data-slot="session-todo-row"
          data-status={todo.status}
          className="flex shrink-0 items-start gap-2 rounded-[4px] px-1.5 py-1"
        >
          <span className="flex h-5 shrink-0 items-center">
            <TodoGlyph status={todo.status} />
          </span>
          <span
            dir="auto"
            data-slot="session-todo-text"
            className="min-w-0 flex-1 text-[15px] leading-[var(--line-height-compact)]"
          >
            {todo.content}
          </span>
        </div>
      ))}
    </MenuScroll>
  )
}
function TodoGlyph(props: { status: TodoStatus }) {
  return (
    <svg
      data-slot="session-todo-glyph"
      data-status={props.status}
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" />
      {props.status === "in_progress" ? (
        <path d="M8 4a4 4 0 0 0 0 8V4Z" fill="currentColor" />
      ) : props.status === "completed" ? (
        <path d="M5 8 7.5 11 11 5.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
      ) : props.status === "cancelled" ? (
        <path d="M3.5 12.5 12.5 3.5" stroke="currentColor" />
      ) : null}
    </svg>
  )
}
