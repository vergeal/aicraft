/** @jsxImportSource react */
import { clsx } from "clsx"
import { useMemo, useEffect, useState, PointerEvent } from "react"
import { Button } from "@aicraft/ui/button"
import { Tabs } from "@aicraft/ui/tabs"
import { IconButton } from "@aicraft/ui/icon-button"
import { Icon } from "@aicraft/ui/icon"
import { Tooltip } from "@aicraft/ui/tooltip"
import { Keybind } from "@aicraft/ui/keybind"
import { uuid } from "@aicraft/util/uuid"
import { useKeyed, usePlugin, usePanel, type MountedSession, type SessionScreen } from "@aicraft/aix/gui"
import type { TerminalModel } from "./model"
import { TerminalTab } from "./tab"
import { Terminal } from "./terminal"
import { focusTerminalById } from "./focus"
import type { TerminalQuoteTarget } from "./quote"
import {
  initialSurfaceState,
  surfaceAt,
  surfaceMounts,
  surfaceShown,
  transitionSurface,
  type SurfaceEvent,
} from "./surface-machine"
/** 每次渲染都会重建这个集合，所以身份比较会让下面的同步每渲染重跑一遍。 */
const sameStrings = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((value) => b.has(value))

/**
 * The routed session's terminals. In the side region each terminal is its own strip tab and `tab` names the one to
 * show; the narrow-screen view has no strip, so it lists the terminals in its own tabs.
 */
export default function TerminalPanel(props: {
  model: TerminalModel
  session: MountedSession
  screen: SessionScreen
  tab: () => string
}) {
  const plugin = usePlugin()
  const keybinds = plugin.keybinds
  const frame = usePanel()
  // `load` 会看住这台服务器并登记这个会话的终端；冻结首渲染会让会话/服务器换了之后仍显示旧的终端句柄。
  const terminal = useMemo(() => props.model.load(props.session), [props.model, props.session])
  const opened = frame.visible
  const present = frame.present
  const mobile = () => frame.placement() === "mobile"
  const active = () => (mobile() ? terminal.active() : terminal.get(props.tab())?.id)
  const failed = () => {
    const view = terminal.view()
    return view.type === "failed" ? view : undefined
  }

  // Selected output quotes into the composer of the screen showing this panel.
  const quote: TerminalQuoteTarget = {
    available: () => opened() && props.screen.composer.quotable(),
    add(text, anchor) {
      const composer = props.screen.composer
      const commentID = uuid()
      composer.attach({
        type: "quote",
        commentID,
        text,
        source: {
          label: plugin.t("quote.label"),
          icon: "terminal",
          subject: "the terminal",
        },
      })
      composer.focus(anchor ? commentID : undefined, {
        anchor,
      })
    },
  }
  useEffect(() => {
    return () => terminal.cancelFocus()
  }, [])
  const [surfaceState, setSurfaceState] = useState(initialSurfaceState)
  const dispatch = (event: SurfaceEvent) => {
    const previous = surfaceState
    const next = transitionSurface(previous, event)
    if (next.state !== previous) setSurfaceState(next.state)
    next.effects.forEach(() => void terminal.new())
  }
  // 键位是用户可改的注册结果，读当前值即可。
  const newTerminalKeybind = [...keybinds.keybind("terminal.new")]

  // Focuses the shown terminal once the panel is visible and a focus request names it.
  useKeyed(
    () => {
      const id = active()
      return opened() && id ? terminal.focusRequest(id) : undefined
    },
    (request) => {
      const id = active()
      const focusFrame = requestAnimationFrame(() => {
        if (!id || !opened() || active() !== id || terminal.focusRequest(id) !== request) return
        focusTerminalById(id)
        const input = document.getElementById(`terminal-wrapper-${id}`)?.querySelector("textarea")
        if (input === document.activeElement) terminal.consumeFocus(id)
      })
      return () => cancelAnimationFrame(focusFrame)
    },
  )

  // Terminals whose tabs the user moved to another pane render there, so this pane lets their screens go.
  // 标签可以在面板之间拖动，冻结首渲染会让这里一直认为所有终端都还在本面板。
  const elsewhere = (() => {
    if (mobile()) return new Set<string>()
    const open = frame.open()
    return new Set(plugin.layout.stored(props.session).filter((id) => !open.includes(id)))
  })()

  // Mounts the terminals the session shows, and their sockets, through the surface machine. The narrow-screen view also
  // creates the first terminal of a session it finds empty.
  useKeyed(
    () => {
      const current = terminal
      return {
        session: current.key,
        ready: current.view().type === "ready",
        connection: current.connection(),
        opened: opened(),
        mobile: mobile(),
        active: active() ?? null,
        terminals: current.all(),
        elsewhere: elsewhere,
      }
    },
    (current) =>
      dispatch({
        type: "sync",
        session: current.session,
        ready: current.ready,
        connection: current.connection,
        opened: current.opened,
        mobile: current.mobile,
        active: current.active,
        terminalIDs: current.terminals.map((info) => info.id),
        elsewhere: current.elsewhere,
      }),
    {
      equals: (previous, next) =>
        previous.session === next.session &&
        previous.ready === next.ready &&
        previous.connection === next.connection &&
        previous.opened === next.opened &&
        previous.mobile === next.mobile &&
        previous.active === next.active &&
        previous.terminals === next.terminals &&
        sameStrings(previous.elsewhere, next.elsewhere),
    },
  )
  const surfaces = () => (
    <div className="flex-1 min-h-0 relative">
      {surfaceMounts(surfaceState).map((mount) => {
        // A mount stays in its session, so its server is the one it mounted with.
        const session = terminal
        const current = surfaceAt(surfaceState, mount)
        return (
          current && (
            <div
              id={`terminal-wrapper-${current.id}`}
              className={clsx("absolute inset-0", {
                hidden: !present() || !surfaceShown(surfaceState, current),
              })}
              // Mod+W closes the selected terminal, so the one in use is selected when two panes show terminals.
              onFocus={() => terminal.select(current.id)}
              onPointerDown={() => terminal.select(current.id)}
            >
              <Terminal
                ptyID={current.id}
                server={session.server()}
                ghostty={props.model.ghostty}
                quote={quote}
                autoFocus={terminal.focusRequested(current.id)}
                onAutoFocus={() => terminal.consumeFocus(current.id)}
                onFailure={() =>
                  dispatch({
                    type: "surface.failed",
                    mount,
                  })
                }
                className="!px-[14px]"
              />
            </div>
          )
        )
      })}
    </div>
  )
  return (
    <div id="terminal-panel" className="flex flex-col size-full">
      {failed() ? (
        <div role="alert" className="flex-1 flex flex-col items-center justify-center gap-3 px-4 text-center">
          <div className="flex flex-col gap-1">
            <div className="text-13-regular text-text-strong">{plugin.t("list.failed")}</div>
            <div className="text-12-regular text-text-weak break-words">{failed()?.error}</div>
          </div>
          <Button size="small" variant="contrast" onClick={() => void terminal.retry()}>
            {plugin.t("common.retry")}
          </Button>
        </div>
      ) : terminal.view().type === "unsupported" ? (
        <div className="flex-1 flex items-center justify-center px-4 text-center text-text-weak pointer-events-none">
          {plugin.t("unavailable")}
        </div>
      ) : terminal.view().type === "ready" ? (
        mobile() ? (
          <>
            <div className="h-[49px] shrink-0 flex border-b border-v2-border-border-base">
              <Tabs
                variant="panel"
                value={terminal.active()}
                onValueChange={(id) => terminal.select(id)}
                className="!h-full min-w-0 !flex-1"
              >
                <Tabs.List
                  className="!border-b-0"
                  onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
                    const focused = document.activeElement
                    if (event.target === focused) return
                    if (focused instanceof HTMLInputElement && event.currentTarget.contains(focused)) focused.blur()
                  }}
                >
                  {terminal.all().map((info) => (
                    <TerminalTab
                      terminal={info}
                      session={terminal}
                      rename={(title) => void terminal.rename(info.id, title)}
                    />
                  ))}
                  <div className="h-full flex items-center justify-center">
                    <Tooltip
                      value={
                        <>
                          {plugin.t("command.new")}
                          {newTerminalKeybind.length > 0 && <Keybind keys={newTerminalKeybind} variant="neutral" />}
                        </>
                      }
                      placement="bottom"
                      className="flex items-center"
                    >
                      <IconButton
                        icon={<Icon name="plus-small" size="large" />}
                        variant="ghost"
                        onClick={() => void terminal.new()}
                        aria-label={plugin.t("command.new")}
                      />
                    </Tooltip>
                  </div>
                </Tabs.List>
              </Tabs>
            </div>
            {surfaces()}
          </>
        ) : (
          surfaces()
        )
      ) : null}
    </div>
  )
}
