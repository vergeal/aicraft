/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { Icon } from "@aicraft/ui/icon"
import { Menu } from "@aicraft/ui/menu"
import * as Popover from "@radix-ui/react-popover"
import { JSX, useMemo } from "react"
import { Accessor } from "@aicraft/ui/react"
import { createStore } from "@aicraft/ui/react"
import {
  ComposerPill,
  type ComposerPillProps,
  type ComposerPillTone,
  type ComposerPillView,
  type IconName,
  type MountedSession,
  type SessionScreen,
} from "@aicraft/aix/gui"
import { usePluginHost } from "@/runtime/plugin/host"
import { Contribution } from "@/runtime/plugin/render"
import { composerLanePlacement, type useComposerLaneAlignment } from "./composer-lane"
type Alignment = ReturnType<ReturnType<typeof useComposerLaneAlignment>>
const tones: Record<ComposerPillTone, string> = {
  success: "text-v2-state-fg-success",
  warning: "text-v2-state-fg-warning",
  danger: "text-v2-state-fg-danger",
}

// Plugin pills in the composer lane, after the app's own: on the side away from the lane's aligned edge. A pill with
// nothing to show renders no element, so the row hides while it is empty and takes no gap in the lane.
export function SessionPluginPills(props: {
  session: MountedSession
  screen: SessionScreen
  /** The lane's alignment, which places the pills and their menus. */
  alignment: Accessor<Alignment>
}) {
  const host = usePluginHost()
  const alignment = props.alignment
  const input: ComposerPillProps = {
    get session() {
      return props.session
    },
    get screen() {
      return props.screen
    },
  }
  const items = useMemo(
    () => host.items(ComposerPill).toSorted((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0)),
    [],
  )
  return (
    items.length > 0 && (
      <div
        data-component="session-plugin-pills"
        className="flex min-w-0 shrink items-center gap-2 [&:not(:has(*))]:hidden"
        className={clsx({
          "-order-2": alignment() === "end",
          "order-2": alignment() !== "end",
        })}
      >
        {items.map((item) => (
          <Contribution plugin={item.plugin}>
            {() => <PluginPill pill={item.value} input={input} alignment={alignment} />}
          </Contribution>
        ))}
      </div>
    )
  )
}
function PluginPill(props: { pill: ComposerPill; input: ComposerPillProps; alignment: Accessor<Alignment> }) {
  const alignment = props.alignment
  const view = useMemo(() => props.pill.show(props.input), [])
  const [state, setState] = createStore({
    open: false,
  })
  return (
    view &&
    (props.pill.menu
      ? (menu) => (
          <Popover
            open={state.open}
            onOpenChange={(open) => setState("open", open)}
            placement={composerLanePlacement(alignment())}
            gutter={8}
          >
            <Popover.Trigger
              as="button"
              type="button"
              data-slot="session-plugin-pill"
              aria-label={view.title}
              data-composer-pill
            >
              <Content view={view} />
            </Popover.Trigger>
            {createPortal(
              <Popover.Content
                data-slot="session-plugin-pill-popover"
                aria-label={view.title ?? view.label}
                data-composer-pill-panel
                className="w-80 p-1"
              >
                <div className="px-2 pt-1 pb-1.5 text-[11px] font-[530] tracking-[0.05px] leading-[var(--line-height-tight)] text-v2-text-text-faint">
                  <span dir="auto" className="line-clamp-3 break-words">
                    {view.title ?? view.label}
                  </span>
                </div>
                {/* Untracked: the content renders once per open; its own reactivity updates it in place. */}
                {(() =>
                  menu()({
                    get session() {
                      return props.input.session
                    },
                    get screen() {
                      return props.input.screen
                    },
                    close: () => setState("open", false),
                  }))()}
              </Popover.Content>,
              document.body,
            )}
          </Popover>
        )
      : view.rows
        ? (rows) => (
            <Menu gutter={8} placement={composerLanePlacement(alignment())}>
              <Menu.Trigger
                as="button"
                type="button"
                data-slot="session-plugin-pill"
                aria-label={view.title}
                data-composer-pill
              >
                <Content view={view} />
              </Menu.Trigger>
              {createPortal(
                <Menu.Content data-slot="session-plugin-pill-menu" aria-label={view.title ?? view.label}>
                  <Menu.Group>
                    <Menu.GroupLabel className="!h-auto max-w-80 !py-1.5">
                      <span dir="auto" className="line-clamp-3 break-words">
                        {view.title ?? view.label}
                      </span>
                    </Menu.GroupLabel>
                    {rows().map((row) => (
                      <Menu.Item
                        data-slot="session-plugin-pill-row"
                        disabled={!row.run}
                        onSelect={() => row.run?.()}
                        badge={row.detail}
                      >
                        <PillIcon name={row.icon} tone={row.tone} />
                        <span dir="auto" className="min-w-0 flex-1 truncate">
                          {row.label}
                        </span>
                      </Menu.Item>
                    ))}
                  </Menu.Group>
                </Menu.Content>,
                document.body,
              )}
            </Menu>
          )
        : null)
  )
}
function Content(props: { view: ComposerPillView }): JSX.Element {
  return (
    <>
      <PillIcon name={props.view.icon} tone={props.view.tone} />
      <span dir="auto" className="min-w-0 max-w-[260px] truncate">
        {props.view.label}
      </span>
    </>
  )
}
function PillIcon(props: { name?: IconName; tone?: ComposerPillTone }) {
  return (
    props.name && (
      <Icon
        name={props.name}
        size="small"
        className={`shrink-0 ${props.tone ? tones[props.tone] : "text-v2-icon-icon-muted"}`}
      />
    )
  )
}
