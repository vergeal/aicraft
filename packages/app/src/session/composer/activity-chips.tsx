/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Menu } from "@aicraft/ui/menu"
import { MenuScroll } from "@aicraft/ui/menu-scroll"
import { Spinner } from "@aicraft/ui/spinner"
import type { ShellOutputInput, ShellOutputOutput } from "@aicraft/client/promise"
import { stripAnsi } from "@aicraft/session-ui/tools/ansi"
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react"
import { useLanguage } from "@/runtime/i18n/language"
import { useSettings } from "@/settings/model"
import { composerLanePlacement, useComposerLaneAlignment } from "./composer-lane"
import { useShellPanel, useShellTail, type ShellEnd } from "./shell-panel"
import "./activity-chips.css"
export type SessionActivityItem = {
  key: string
  type: "subagent" | "shell"
  label?: string
  agent?: string
  sessionID?: string
  target: string
  // When the work started running, from the server's record of it.
  started: number
}
type DurationKey =
  | "ui.message.duration.seconds"
  | "ui.message.duration.minutesSeconds"
  | "ui.message.duration.hoursMinutes"

// 12s, 1m 05s, 1h 02m: the trailing unit is padded so ticking keeps the same digit count.
export function formatElapsed(ms: number, t: (key: DurationKey, params: Record<string, string>) => string) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const pad = (value: number) => String(value).padStart(2, "0")
  if (total < 60)
    return t("ui.message.duration.seconds", {
      count: String(total),
    })
  if (total < 3600)
    return t("ui.message.duration.minutesSeconds", {
      minutes: String(Math.floor(total / 60)),
      seconds: pad(total % 60),
    })
  return t("ui.message.duration.hoursMinutes", {
    hours: String(Math.floor(total / 3600)),
    minutes: pad(Math.floor(total / 60) % 60),
  })
}

// Live work above the composer, one capsule like the iOS app's background-work summary, in the composer lane.
export function SessionActivityChips(props: {
  subagents: readonly SessionActivityItem[]
  shells: readonly SessionActivityItem[]
  shell: {
    directory: string
    output: (input: ShellOutputInput) => Promise<ShellOutputOutput>
    ended: (id: string) => Promise<(Omit<ShellEnd, "completed"> & { completed?: number }) | undefined>
  }
  onOpen: (item: SessionActivityItem) => void
  onStop: (item: SessionActivityItem) => Promise<boolean>
  // The menu closed with nothing left running, so the capsule and its trigger are gone; focus goes to the composer.
  onEmpty: () => void
}) {
  const language = useLanguage()
  const settings = useSettings()
  const [open, setOpen] = useState(false)
  const panel = useShellPanel({
    shells: () => props.shells,
    stop: props.onStop,
    ended: props.shell.ended,
  })
  const shell = panel.state.shell
  const shellEnd = panel.state.end

  // A shell that ended while its panel is open still counts until the menu closes.
  const held = shell && !props.shells.some((item) => item.key === shell.key) ? 1 : 0
  const counts = {
    subagents: props.subagents.length,
    shells: props.shells.length + (open ? held : 0),
  }
  const active = settings.general.backgroundActivity !== "off" && (counts.subagents > 0 || counts.shells > 0)
  const alignment = useComposerLaneAlignment()

  // A subagent can only be interrupted once its child session exists.
  const stoppable = (item: SessionActivityItem) => item.type === "shell" || !!item.sessionID
  const row = (item: SessionActivityItem) => ({
    "data-stoppable": stoppable(item) || undefined,
    // A shell opens its own panel in place; a subagent opens where it runs.
    closeOnSelect: item.type !== "shell",
    onSelect: () => (item.type === "shell" ? panel.open(item) : props.onOpen(item)),
    onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if ((event.key !== "Delete" && event.key !== "Backspace") || !stoppable(item)) return
      event.preventDefault()
      void props.onStop(item)
    },
  })

  // One clock for every row, ticking only while the panel is open.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!open || !active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [open, active])

  const rows = useRef(new Map<string, HTMLElement>())
  const content = useRef<HTMLDivElement | null>(null)
  const back = useRef<HTMLElement | null>(null)
  const frame = useRef(0)
  const later = (move: () => void) => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(move)
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  // Opening a shell moves focus to its back arrow.
  useEffect(() => {
    if (!shell) return
    later(() => {
      if (open) back.current?.focus()
    })
  }, [shell?.key])

  // Going back returns focus to that shell's row, or to the first row once the shell has ended and left the list. With
  // nothing left to list, going back closes the menu.
  const goBack = () => {
    const key = shell?.key
    if (props.subagents.length + props.shells.length === 0) return changeOpen(false)
    panel.back()
    later(() => {
      if (!open) return
      const target = key ? rows.current.get(key) : undefined
      if (target?.isConnected) return target.focus()
      content.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    })
  }

  // Stop gives way to how the shell ended; keep focus in the panel when it held Stop.
  useEffect(() => {
    if (!shellEnd) return
    const activeElement = document.activeElement
    if (
      !activeElement ||
      activeElement === document.body ||
      !activeElement.isConnected ||
      activeElement.matches('[role="menu"]')
    )
      back.current?.focus()
  }, [shellEnd])

  // The menu always opens on the list, and closing forgets the shell so nothing follows it while the menu is shut.
  const changeOpen = (value: boolean) => {
    setOpen(value)
    if (value) return
    panel.back()
    cancelAnimationFrame(frame.current)
    if (props.subagents.length + props.shells.length > 0) return
    later(() => {
      const activeElement = document.activeElement
      if (!activeElement || activeElement === document.body || !activeElement.isConnected) props.onEmpty()
    })
  }

  // The run time and the stop button share the row's end; hovering a stoppable row swaps one for the other.
  const end = (item: SessionActivityItem) => (
    <span data-slot="session-activity-end">
      <span
        data-slot="session-activity-elapsed"
        dir="auto"
        className="text-[12px] tabular-nums whitespace-nowrap text-v2-text-text-muted"
      >
        {formatElapsed(now - item.started, language.t)}
      </span>
      {stopButton(item)}
    </span>
  )
  const stopButton = (item: SessionActivityItem) =>
    stoppable(item) && (
      <>
        {/* The row selects on press, so the stop button keeps its pointer events to itself. */}
        <IconButton
          type="button"
          size="small"
          variant="ghost-muted"
          tabIndex={-1}
          data-slot="session-activity-stop"
          icon={<Icon name="outline-xmark" size="small" />}
          aria-label={language.t(
            item.type === "shell" ? "session.running.stop.shell" : "session.running.stop.subagent",
          )}
          onPointerDown={(event) => {
            event.preventDefault()
            event.stopPropagation()
          }}
          onPointerUp={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            void props.onStop(item)
          }}
        />
      </>
    )
  const label = language.activitySummary(counts)

  // Each session mounts its own composer, so a capsule that is already there on a switch stays at rest; only work that
  // starts while the session is open fades in.
  const [enter, setEnter] = useState(!active)
  // 活动结束时重置「淡入起点」并收起菜单；依赖写空只在首帧判断，之后的结束不会执行。
  useEffect(() => {
    if (active) return
    setEnter(true)
    changeOpen(false)
  }, [active])

  if (!active) return null
  return (
    <div data-component="session-activity-chips" className="flex min-w-0 shrink items-center">
      <Menu gutter={8} placement={composerLanePlacement(alignment)} open={open} onOpenChange={changeOpen}>
        <Menu.Trigger
          as="button"
          type="button"
          data-slot="session-activity-chip"
          aria-label={label}
          data-composer-pill
          className={clsx(
            "pointer-events-auto flex h-7 min-w-0 max-w-full items-center gap-2 rounded-[12px] border-[0.5px] border-v2-border-border-muted ps-2.5 pe-2.5 text-[15px] font-[400] leading-text-compact tracking-[-0.04px] whitespace-nowrap tabular-nums text-v2-text-text-base shadow-[var(--v2-elevation-raised)] outline-none duration-150 ease-out motion-reduce:animate-none",
            {
              "animate-in fade-in": enter,
            },
          )}
        >
          <Spinner width={16} height={16} className="shrink-0 text-v2-icon-icon-muted" />
          <span data-slot="session-activity-summary" className="flex min-w-0 items-center gap-2 overflow-hidden">
            {language.activitySummaryRich(counts, (text) => (
              <span className="truncate">
                <bdi>{text}</bdi>
              </span>
            ))}
          </span>
        </Menu.Trigger>
        {createPortal(
          <Menu.Content
            data-slot="session-activity-panel"
            data-view={shell ? "shell" : "list"}
            aria-label={label}
            ref={content}
          >
            {shell ? (
              <>
                <div data-slot="session-activity-shell-header">
                  <Menu.Item
                    data-slot="session-activity-back"
                    aria-label={language.t("session.activity.shell.back")}
                    closeOnSelect={false}
                    onSelect={goBack}
                    ref={(element: HTMLElement | null) => {
                      back.current = element
                    }}
                  >
                    <Icon name="arrow-left" size="small" />
                  </Menu.Item>
                  <span dir="ltr" data-slot="session-activity-shell-command" className="min-w-0 flex-1 truncate">
                    {shell.label}
                  </span>
                  <span
                    data-slot="session-activity-elapsed"
                    dir="auto"
                    className="text-[11px] tabular-nums whitespace-nowrap text-v2-text-text-muted"
                  >
                    {formatElapsed((shellEnd?.completed ?? now) - shell.started, language.t)}
                  </span>
                  {shellEnd ? (
                    <span
                      data-slot="session-activity-shell-status"
                      data-failed={
                        shellEnd.status === "timeout" ||
                        (shellEnd.status === "exited" && !!shellEnd.exit) ||
                        undefined
                      }
                      role="status"
                    >
                      {endLabel(shellEnd, language.t)}
                    </span>
                  ) : (
                    <Menu.Item
                      data-slot="session-activity-shell-stop"
                      closeOnSelect={false}
                      aria-disabled={panel.state.stopping || panel.state.ending || undefined}
                      onSelect={panel.stop}
                    >
                      {language.t(
                        panel.state.stopping ? "session.activity.shell.stopping" : "session.activity.shell.stop",
                      )}
                    </Menu.Item>
                  )}
                </div>
                <ShellTail
                  id={shell.target}
                  directory={props.shell.directory}
                  running={!shellEnd}
                  load={props.shell.output}
                />
              </>
            ) : (
              <MenuScroll>
                {props.subagents.map((item) => (
                  <Menu.Item key={item.key} {...row(item)}>
                    <Spinner width={16} height={16} className="shrink-0 text-v2-icon-icon-muted" />
                    <span className="shrink-0 font-[530]">
                      <bdi>
                        {item.agent
                          ? `${item.agent[0].toUpperCase()}${item.agent.slice(1)}`
                          : language.t("ui.tool.agent.default")}
                      </bdi>
                    </span>
                    <span dir="auto" className="min-w-0 flex-1 truncate text-v2-text-text-muted">
                      {item.label}
                    </span>
                    {end(item)}
                  </Menu.Item>
                ))}
                {props.shells.map((item) => (
                  <Menu.Item
                    key={item.key}
                    {...row(item)}
                    ref={(element: HTMLElement | null) => {
                      if (element) rows.current.set(item.key, element)
                      else rows.current.delete(item.key)
                    }}
                  >
                    <Icon name="console" className="shrink-0 text-v2-icon-icon-muted" />
                    <span
                      dir="ltr"
                      className="min-w-0 flex-1 truncate font-mono text-[13px] tracking-[-0.04px] text-v2-text-text-base"
                    >
                      {item.label}
                    </span>
                    {end(item)}
                  </Menu.Item>
                ))}
              </MenuScroll>
            )}
          </Menu.Content>,
          document.body,
        )}
      </Menu>
    </div>
  )
}
function endLabel(end: ShellEnd, t: ReturnType<typeof useLanguage>["t"]) {
  if (end.status === "timeout") return t("session.activity.shell.timeout")
  if (end.status === "killed") return t("session.activity.shell.killed")
  if (end.exit === undefined) return t("session.activity.shell.exited")
  return t("session.activity.shell.exitCode", {
    code: String(end.exit),
  })
}
const TAIL_LINES = 14

// The last lines of a shell's output, read the way the timeline reads it: escape codes stripped, carriage returns as
// line breaks.
function ShellTail(props: {
  id: string
  directory: string
  running: boolean
  load: (input: ShellOutputInput) => Promise<ShellOutputOutput>
}) {
  const language = useLanguage()
  const output = useShellTail({
    id: () => props.id,
    directory: () => props.directory,
    running: () => props.running,
    load: props.load,
  })
  const tail = stripAnsi(output).replace(/\r\n?/g, "\n").trimEnd().split("\n").slice(-TAIL_LINES).join("\n")
  const scroller = useRef<HTMLDivElement | null>(null)
  // Wrapped lines can outgrow the box; keep the newest output in view.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [tail])
  return (
    <div data-slot="session-activity-shell-output" data-scrollable ref={scroller}>
      {tail ? (
        <pre dir="ltr">
          <code>{tail}</code>
        </pre>
      ) : (
        <span data-slot="session-activity-shell-empty">{language.t("session.activity.shell.empty")}</span>
      )}
    </div>
  )
}
