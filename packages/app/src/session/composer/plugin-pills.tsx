/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { Icon } from "@aicraft/ui/icon"
import { Menu } from "@aicraft/ui/menu"
import * as Popover from "@radix-ui/react-popover"
import { useState } from "react"
import {
  ComposerPill,
  type ComposerPillProps,
  type ComposerPillTone,
  type ComposerPillView,
  type IconName,
  type MountedSession,
  type SessionScreen,
} from "@aicraft/aix/gui"
import { usePluginItems } from "@/runtime/plugin/host"
import { Contribution } from "@/runtime/plugin/render"
import { composerLanePlacement, useComposerLaneAlignment } from "./composer-lane"

type Alignment = ReturnType<typeof useComposerLaneAlignment>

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
  alignment: Alignment
}) {
  // usePluginItems 订阅插件注册表；直接 host.items(ComposerPill) 只在挂载时读一次，
  // 后加载的插件永远加不上 pill。
  const items = usePluginItems(ComposerPill).toSorted((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0))
  if (items.length === 0) return null
  return (
    <div
      data-component="session-plugin-pills"
      className={clsx("flex min-w-0 shrink items-center gap-2 [&:not(:has(*))]:hidden", {
        "-order-2": props.alignment === "end",
        "order-2": props.alignment !== "end",
      })}
    >
      {items.map((item) => (
        <Contribution key={item.plugin + item.value.id} plugin={item.plugin}>
          {() => (
            <PluginPill
              pill={item.value}
              input={{ session: props.session, screen: props.screen }}
              alignment={props.alignment}
            />
          )}
        </Contribution>
      ))}
    </div>
  )
}

function PluginPill(props: { pill: ComposerPill; input: ComposerPillProps; alignment: Alignment }) {
  const view = props.pill.show(props.input)
  const [open, setOpen] = useState(false)
  if (!view) return null

  const trigger = (
    <button type="button" data-slot="session-plugin-pill" aria-label={view.title ?? view.label} data-composer-pill>
      <Content view={view} />
    </button>
  )

  if (props.pill.menu) {
    const menu = props.pill.menu
    return (
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>{trigger}</Popover.Trigger>
        {createPortal(
          <Popover.Content
            data-slot="session-plugin-pill-popover"
            aria-label={view.title ?? view.label}
            data-composer-pill-panel
            side="top"
            align={props.alignment === "center" ? "center" : props.alignment}
            sideOffset={8}
            className="w-80 p-1"
          >
            <div className="px-2 pt-1 pb-1.5 text-[11px] font-[530] tracking-[0.05px] leading-[var(--line-height-tight)] text-v2-text-text-faint">
              <span dir="auto" className="line-clamp-3 break-words">
                {view.title ?? view.label}
              </span>
            </div>
            {menu({ session: props.input.session, screen: props.input.screen, close: () => setOpen(false) })}
          </Popover.Content>,
          document.body,
        )}
      </Popover.Root>
    )
  }

  if (view.rows)
    return (
      <Menu placement={composerLanePlacement(props.alignment)} gutter={8}>
        <Menu.Trigger asChild>{trigger}</Menu.Trigger>
        {createPortal(
          <Menu.Content data-slot="session-plugin-pill-menu" aria-label={view.title ?? view.label}>
            <Menu.Group>
              <Menu.GroupLabel className="!h-auto max-w-80 !py-1.5">
                <span dir="auto" className="line-clamp-3 break-words">
                  {view.title ?? view.label}
                </span>
              </Menu.GroupLabel>
              {view.rows.map((row) => (
                <Menu.Item
                  key={row.label}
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

  return (
    <button
      type="button"
      data-slot="session-plugin-pill"
      aria-label={view.title ?? view.label}
      data-composer-pill
      onClick={() => view.run?.()}
    >
      <Content view={view} />
    </button>
  )
}

function Content(props: { view: ComposerPillView }) {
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
  if (!props.name) return null
  return (
    <Icon
      name={props.name}
      size="small"
      className={clsx("shrink-0", props.tone ? tones[props.tone] : "text-v2-icon-icon-muted")}
    />
  )
}
