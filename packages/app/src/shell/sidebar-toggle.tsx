/** @jsxImportSource react */
import { useMediaQuery } from "@aicraft/ui/use-media-query"
import { clsx } from "clsx"
import { useCallback, useEffect, useRef, useState } from "react"

import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Keybind } from "@aicraft/ui/keybind"
import { Tooltip } from "@aicraft/ui/tooltip"
import { useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useSettings } from "@/settings/model"
import { sidebarUnread } from "@/shell/sidebar-peek"

// The toggle's dot for sidebar sessions with unread activity, shown while the sidebar is closed.
function UnreadBadge(props: { show: boolean; ring: "base" | "deep" }) {
  return (
    props.show && (
      <span
        data-slot="sidebar-toggle-unread"
        aria-hidden="true"
        className={clsx("pointer-events-none absolute -top-0.5 -end-0.5 size-[7px] rounded-full bg-v2-background-bg-accent", {
          "shadow-[0_0_0_1.5px_var(--v2-background-bg-base)]": props.ring === "base",
          "shadow-[0_0_0_1.5px_var(--v2-background-bg-deep)]": props.ring === "deep",
        })}
      />
    )
  )
}

// The desktop window sets `trafficLightPosition: { x: 14, y: 14 }`, and the titlebar moves the buttons down to share the
// header's center line in vertical tabs. macOS 26 and later draw 14px buttons on a 23px pitch, so the zoom button ends
// 74px from the window edge. macOS 15 and earlier end at 68px.
const macTrafficLightsBaseWidth = 74

// Native buttons stay 14pt while their centers follow renderer zoom.
export function macVerticalTrafficLights(zoom: number) {
  const x = 27 * zoom - 7
  const y = 32 * zoom - 7
  return {
    x,
    y,
    width: x + macTrafficLightsBaseWidth - 14,
  }
}
const macTrafficLightsGap = 10

// The toggle's 28px plus a 4px gap before the header contents.
const slotWidth = 32

// The shell's 8px inline inset plus the session header's 10px start padding.
const contentStart = 18

/** Where the collapsed toggle's slot ends without traffic lights, in pixels from the window's start edge. */
export const collapsedSidebarToggleEnd = contentStart + slotWidth

/**
 * `handoff` makes this one of the two vertical-tabs toggles that read as one icon: "out" sits in the sidebar's header
 * and shows only while the sidebar rests open; "in" shows otherwise, travelling from the header's spot to the
 * collapsed one on the sidebar's spring as its glyph turns from the open one to the closed one.
 */
export function SidebarToggle(props: { handoff?: "out" | "in" }) {
  const command = useCommand()
  const language = useLanguage()
  const settings = useSettings()
  const keybind = () => command.keybindParts("sidebar.toggle")
  const side = props.handoff
  const full = useRef<SVGSVGElement | null>(null)
  const outline = useRef<HTMLSpanElement | null>(null)
  const unread = () => !settings.appearance.sidebarOpen && sidebarUnread()
  const paints = {
    out: (button: HTMLElement, closed: number) => {
      travel.header = button
      button.style.opacity = closed === 0 ? "" : "0"
    },
    in: (button: HTMLElement, closed: number) => {
      travel.toggle = button
      const moving = closed > 0 && closed < 1
      travel.dx = moving ? travel.x * (1 - closed) : 0
      travel.dy = moving ? travel.y * (1 - closed) : 0
      button.style.opacity = closed === 0 ? "0" : ""
      button.style.transform = moving ? `translate3d(${travel.dx}px, ${travel.dy}px, 0)` : ""
      if (full.current) full.current.style.opacity = `${1 - closed}`
      if (outline.current) outline.current.style.opacity = `${closed}`
    },
  }
  // Both paints are hooks, so both run every render; only the one this toggle is hands its ref.
  const outRef = useCollapsedRef(paints.out)
  const inRef = useCollapsedRef(paints.in)
  const ref = side ? (side === "out" ? outRef : inRef) as React.Ref<HTMLButtonElement> : undefined
  return (
    <Tooltip
      className="shrink-0 [app-region:no-drag]"
      placement="bottom"
      // Held shut while the closed sidebar peeks on hover, where it would cover the peek.
      forceOpen={!settings.appearance.sidebarOpen ? false : undefined}
      value={
        <>
          {language.t("command.sidebar.toggle")}
          {keybind().length > 0 && <Keybind keys={keybind()} variant="neutral" />}
        </>
      }
    >
      <IconButton
        ref={ref}
        type="button"
        variant="ghost-muted"
        size="large"
        className="shrink-0 rounded-[var(--radius-control)]"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => settings.appearance.setSidebarOpen(!settings.appearance.sidebarOpen)}
        aria-label={language.t(unread() ? "command.sidebar.toggle.unread" : "command.sidebar.toggle")}
        aria-expanded={settings.appearance.sidebarOpen}
        aria-controls="vertical-tabs-sidebar"
        icon={
          side === "in" ? (
            <span className="relative -top-px flex">
              <Icon ref={full} name="layout-left-full" />
              <span ref={outline} className="absolute inset-0 flex">
                <Icon name="layout-left" />
                <UnreadBadge show={unread()} ring="base" />
              </span>
            </span>
          ) : (
            <span className="relative -top-px flex">
              <Icon
                name={
                  side === "out" || (!side && settings.appearance.sidebarOpen) ? "layout-left-full" : "layout-left"
                }
              />
              <UnreadBadge show={!side && unread()} ring="deep" />
            </span>
          )
        }
      />
    </Tooltip>
  )
}

// Where the collapsed sidebar's toggle sits at the start of the content area. Windows keeps its titlebar in vertical
// tabs mode, so the toggle lives there instead.
function useCollapsedSlot() {
  const platform = usePlatform()
  const settings = useSettings()
  const desktop = useMediaQuery("(min-width: 768px)")
  const windows = () => platform.platform === "desktop" && platform.os === "windows"
  const mac = () => platform.platform === "desktop" && platform.os === "macos" && !platform.windowFullscreen?.()
  return {
    visible: () => desktop && !windows() && settings.appearance.tabLayout !== "horizontal",
    open: settings.appearance.sidebarOpen,
    // Lays the toggle out as if the traffic lights were the header's first control.
    width: () =>
      mac()
        ? macVerticalTrafficLights(platform.webviewZoom?.() ?? 1).width / (platform.webviewZoom?.() ?? 1) +
          macTrafficLightsGap -
          contentStart +
          slotWidth
        : slotWidth,
  }
}
const slotClass = "flex shrink-0 justify-end overflow-hidden"

// How far closed the left sidebar is, from 0 to 1. The shell paints it on every frame of the sidebar's motion; the
// space headers keep for the collapsed toggle grows with it, so header contents travel with the sidebar's edge.
const collapsed = {
  closed: 0,
  slots: new Set<() => void>(),
}
export function paintCollapsedSlots(closed: number) {
  collapsed.closed = closed
  collapsed.slots.forEach((paint) => paint())
}

// The two vertical-tabs toggles, how far the header one rests from the collapsed one (x, y), and the offset the
// collapsed one is drawn at now (dx, dy).
type Travel = {
  header?: HTMLElement
  toggle?: HTMLElement
  x: number
  y: number
  dx: number
  dy: number
}
const travel: Travel = {
  x: 0,
  y: 0,
  dx: 0,
  dy: 0,
}

/**
 * Measures, in the frame loop's read phase of the sidebar's motion, how far the header toggle rests from the collapsed
 * one. The header toggle rides the sidebar's contents, `offset` pixels short of where it rests open.
 */
export function measureSidebarToggles(offset: number) {
  if (!travel.header?.isConnected || !travel.toggle?.isConnected) return
  const header = travel.header.getBoundingClientRect()
  const toggle = travel.toggle.getBoundingClientRect()
  const direction = document.documentElement.dir === "rtl" ? -1 : 1
  travel.x = header.left + direction * offset - (toggle.left - travel.dx)
  travel.y = header.top - (toggle.top - travel.dy)
}

/**
 * A ref whose element `paint` styles from how far closed the sidebar is, now and on every frame of its motion.
 *
 * The ref has one identity for the component's lifetime. Solid assigned the element to a plain variable at mount, so a
 * fresh callback per render cost nothing; React compares a callback ref by identity, so a new one every render detaches
 * and re-attaches the same node, and each attach painted again from the observers that watch it.
 */
function useCollapsedRef(paint: (element: HTMLElement, closed: number) => void) {
  const latest = useRef(paint)
  latest.current = paint
  const [target, setTarget] = useState<HTMLElement | undefined>(undefined)
  const repaint = useCallback(() => {
    if (target) latest.current(target, collapsed.closed)
  }, [target])
  useEffect(() => {
    collapsed.slots.add(repaint)
    return () => {
      collapsed.slots.delete(repaint)
    }
  }, [repaint])
  useEffect(() => {
    repaint()
  }, [repaint])
  return useCallback((element: HTMLElement | null) => {
    setTarget(element ?? undefined)
  }, [])
}

/** A ref for a slot that is `width` wide while the sidebar is closed. */
function useSlotRef(width: () => number) {
  return useCollapsedRef((slot, closed) => (slot.style.width = `${width() * closed}px`))
}

// Floats over the top of every screen, centered on the session header's 48px row, where the content starts once the
// sidebar has closed. It sits outside the sidebar and the content, so neither clips it as it travels.
export function CollapsedSidebarToggle() {
  const slot = useCollapsedSlot()
  return (
    slot.visible() && (
      <div
        data-slot="collapsed-sidebar-toggle"
        style={{
          width: `${slot.width()}px`,
        }}
        className={`absolute top-[calc(var(--shell-top-inset,8px)+10px)] start-[calc(var(--shell-inline-inset,8px)+10px)] z-40 flex shrink-0 justify-end`}
        inert={slot.open}
      >
        <div className="flex shrink-0 pe-1">
          <SidebarToggle handoff="in" />
        </div>
      </div>
    )
  )
}

// Reserves the floating toggle's room in a header, pushing its contents along while the toggle is shown. `start` is where
// the space begins, in pixels from the content area's start edge, so every header's contents line up after the toggle.
export function CollapsedSidebarToggleSpace(props: { start?: number; className?: string }) {
  const slot = useCollapsedSlot()
  const ref = useSlotRef(() => slot.width() + contentStart - (props.start ?? contentStart))
  return slot.visible() && <div ref={ref as React.Ref<HTMLDivElement>} aria-hidden="true" className={`${slotClass} ${props.className ?? ""}`} />
}
