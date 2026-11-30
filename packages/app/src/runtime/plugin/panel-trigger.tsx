/** @jsxImportSource react */
import { clsx } from "clsx"
import { JSX, useMemo, ReactNode } from "react"
import { Tabs } from "@aicraft/ui/tabs"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Keybind } from "@aicraft/ui/keybind"
import { Tooltip } from "@aicraft/ui/tooltip"
import type { MountedSession } from "@aicraft/aix/gui"
import type { BuiltinPanelTab } from "@aicraft/aix/gui/builtin"
import { useLanguage } from "@/runtime/i18n/language"
import { useCommand } from "@/shell/commands/command"
import { Contribution } from "./render"

/** One panel tab trigger. The plugin supplies the content; the host owns close, drag, and ids. */
export function PanelTrigger(props: {
  value: string
  plugin: string
  tab: BuiltinPanelTab
  session: MountedSession
  active: boolean
  preview: boolean
  /** The tab is being dragged to another place. */
  dragging?: boolean
  /** Starts dragging the tab; pinned and non-draggable tabs never drag. */
  onDragStart?: (event: PointerEvent) => void
  onClose: (value: string) => void
  onPromote: (value: string) => void
}): JSX.Element {
  const language = useLanguage()
  const command = useCommand()
  const closeKeybind = useMemo(() => command.keybindParts("file.close"), [])

  // The label renders once per label function; state is read through getters so neither selection nor a session
  // switch remounts it.
  const state = {
    get active() {
      return props.active
    },
    get preview() {
      return props.preview
    },
    get session() {
      return props.session
    },
  }
  const label = useMemo(() => props.tab.label, [])
  const rendered = useMemo(() => {
    const render = label
    if (!render) return
    return <Contribution plugin={props.plugin}>{() => (() => render(state))()}</Contribution>
  }, [label])
  const content = () => rendered ?? props.tab.title
  const tooltip = (button: ReactNode) => (
    <Tooltip
      value={
        <>
          {language.t("common.closeTab")}
          {closeKeybind.length > 0 && <Keybind keys={closeKeybind} variant="neutral" />}
        </>
      }
      placement="bottom"
      gutter={10}
    >
      {button}
    </Tooltip>
  )
  const closeButton = (reveal: boolean) =>
    tooltip(
      <IconButton
        size="small"
        variant="ghost-muted"
        className={clsx(
          reveal && "hover-reveal relative z-10 group-hover:opacity-100",
          reveal && props.active && "opacity-100",
        )}
        onPointerDown={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          props.onClose(props.value)
        }}
        icon={<Icon name="xmark-small" />}
        aria-label={language.t("common.closeTab")}
      />,
    )
  const compactClose = () =>
    tooltip(<Tabs.CloseButton onClick={() => props.onClose(props.value)} aria-label={language.t("common.closeTab")} />)
  const closable = useMemo(() => props.tab.closable, [])

  // Built from the current closable mode; a refreshed RegionEntry keeps the same mode, so the
  // button is not recreated mid-click.
  const close: ReactNode | undefined = (() => {
    const mode = closable
    if (mode === false) return undefined
    if (mode === "compact") return compactClose()
    return closeButton(mode === "hover")
  })()
  return (
    <div
      data-pane-tab={props.value}
      className={clsx("h-full flex items-center", {
        "opacity-40": props.dragging,
      })}
      onPointerDown={(event) => {
        if (props.tab.pinned || props.tab.draggable === false || !props.onDragStart) return
        if (event.target instanceof Element && event.target.closest('input, [contenteditable="true"]')) return
        props.onDragStart(event.nativeEvent)
      }}
    >
      {props.tab.pinned ? (
        <Tabs.Trigger
          value={props.value}
          id={props.tab.dom?.tab}
          aria-controls={props.active ? props.tab.dom?.panel : undefined}
        >
          <span className="min-w-0 truncate">{content()}</span>
        </Tabs.Trigger>
      ) : props.tab.draggable === false && props.tab.closable === "compact" ? (
        <Tabs.Trigger
          value={props.value}
          id={props.tab.dom?.tab}
          onMiddleClick={() => props.onClose(props.value)}
          closeButton={compactClose()}
          hideCloseButton
        >
          <span className="min-w-0 truncate">{content()}</span>
        </Tabs.Trigger>
      ) : props.tab.draggable === false ? (
        <Tabs.Trigger
          value={props.value}
          id={props.tab.dom?.tab}
          className="group"
          onMiddleClick={props.tab.closable === false ? undefined : () => props.onClose(props.value)}
          closeButton={close}
          hideCloseButton
        >
          <span className="min-w-0 truncate">{content()}</span>
        </Tabs.Trigger>
      ) : null}
    </div>
  )
}
