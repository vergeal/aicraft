/** @jsxImportSource react */
import { Menu } from "@aicraft/ui/menu"
import { Tabs } from "@aicraft/ui/tabs"
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { JSX } from "react"
import type { PersistentPtyInfo } from "@aicraft/client"
import { usePlugin } from "@aicraft/aix/gui"
import type { TerminalSession } from "./model"
import { terminalTabLabel } from "./title"
import { focusTerminalById } from "./focus"
import { createInlineRename } from "./inline-rename"
/** A terminal's tab in the narrow-screen view. Without `rename` the terminal cannot be renamed. */
export function TerminalTab(props: {
  terminal: PersistentPtyInfo
  session: TerminalSession
  /** Receives the edited title, or `null` for an emptied field; unchanged titles are the receiver's to skip. */
  rename?: (title: string | null) => void
}): JSX.Element {
  const plugin = usePlugin()
  const rename = createInlineRename({
    title: () => props.terminal.title,
    rename: () => props.rename,
  })
  const label = () =>
    terminalTabLabel({
      title: props.terminal.title,
      t: plugin.t,
    })
  const close = () => void props.session.close(props.terminal.id)
  const focus = () => {
    if (rename.editing()) return
    props.session.requestFocus(props.terminal.id)
    props.session.select(props.terminal.id)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    focusTerminalById(props.terminal.id)
    const input = document.getElementById(`terminal-wrapper-${props.terminal.id}`)?.querySelector("textarea")
    if (input === document.activeElement) props.session.consumeFocus(props.terminal.id)
  }

  // The field renders inside the strip's tab trigger, so it keeps its keys, pointer and focus from the trigger: the
  // tab list returns focus that enters it from outside to the trigger.
  const isolate = (event: { stopPropagation(): void }) => event.stopPropagation()
  return (
    <div className="h-full flex items-center outline-none focus:outline-none focus-visible:outline-none">
      <Menu.Context>
        <Menu.Context.Trigger asChild>
          <div className="relative">
            <Tabs.Trigger
              value={props.terminal.id}
              onMouseDown={(e) => {
                // Switch on mousedown to shave the press-release delay off tab switches.
                if (e.button !== 0) return
                if (rename.editing()) return
                focus()
              }}
              onClick={(e) => {
                // Mouse navigation already happened on mousedown; detail 0 means keyboard activation.
                if (e.detail > 0) return
                focus()
              }}
              onMiddleClick={close}
              closeButton={<Tabs.CloseButton className="h-5 w-5" onClick={close} aria-label={plugin.t("close")} />}
              hideCloseButton
            >
              <span
                className={clsx("truncate", {
                  invisible: rename.editing(),
                })}
                data-slot="terminal-tab-title"
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  e.preventDefault()
                  rename.start("pointer")
                }}
              >
                {label()}
              </span>
            </Tabs.Trigger>
            {rename.editing() && (
              <div className="absolute inset-0 flex items-center bg-v2-background-bg-layer-01 z-10 pointer-events-auto rounded-[6px] shadow-[inset_0_0_0_0.5px_var(--v2-border-border-muted)] px-2">
                <input
                  ref={rename.ref}
                  type="text"
                  aria-label={plugin.t("common.rename")}
                  value={rename.draft()}
                  onChange={(e) => rename.change(e.currentTarget.value)}
                  onBlur={rename.blur}
                  onKeyDown={(e) => {
                    isolate(e)
                    rename.keydown(e)
                  }}
                  onKeyUp={isolate}
                  onFocus={isolate}
                  onPointerDown={isolate}
                  onMouseDown={isolate}
                  onClick={isolate}
                  className="bg-transparent border-none outline-none min-w-0 flex-1 p-0 text-[15px] leading-4 tracking-[-0.04px] text-v2-text-text-base [font-weight:440] [font-variation-settings:'slnt'_0] [font-variant-numeric:tabular-nums]"
                />
              </div>
            )}
          </div>
        </Menu.Context.Trigger>
        {createPortal(
          <Menu.Context.Content onCloseAutoFocus={rename.closeAutoFocus}>
            <Menu.Item disabled={!props.rename} onSelect={() => rename.start("menu")}>
              {plugin.t("common.rename")}
            </Menu.Item>
            <Menu.Item onSelect={close}>{plugin.t("common.close")}</Menu.Item>
          </Menu.Context.Content>,
          document.body,
        )}
      </Menu.Context>
    </div>
  )
}
