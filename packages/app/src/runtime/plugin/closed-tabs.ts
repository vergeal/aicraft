/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { createStore } from "@aicraft/ui/state"
import { liveStore } from "@/runtime/persistence/live-store"
import { createSetStore } from "@/runtime/persistence/set-store"
import type { Panel, PanelProps, SessionRef } from "@aicraft/aix/gui"
import { adjacentTabKey } from "@/shell/titlebar/tab-order"

/** The most closed tabs a session keeps. */
export const CLOSED_TABS_LIMIT = 30

/** A side tab the user closed, as the new tab view lists it and ⌘⇧T brings it back. */
export type ClosedSideTab = {
  /** `${plugin}:${tab id}`. */
  readonly key: string
  readonly title: string
  /** An icon name; stored, so check it before drawing. */
  readonly icon?: string
  /** The workspace file the tab showed, if any. */
  readonly file?: string
  /** A muted detail after the title. */
  readonly detail?: string
  /** What the panel's `restore` needs. */
  readonly data?: string
  /** When it closed, in milliseconds since the epoch. */
  readonly closed: number
}

/** Where a session's closed tabs live, newest first. */
export type ClosedTabsStore = {
  list(session: SessionRef): readonly ClosedSideTab[]
  write(session: SessionRef, entries: readonly ClosedSideTab[]): void
}

/** Each session's closed side tabs, newest first, up to `CLOSED_TABS_LIMIT`. In memory unless given a store. */
export function createClosedTabs(store: ClosedTabsStore = memoryStore()) {
  return {
    /** Reactive. */
    list: store.list,
    push(session: SessionRef, entry: Omit<ClosedSideTab, "closed">) {
      store.write(
        session,
        [
          {
            ...entry,
            closed: Date.now(),
          },
          ...store.list(session).filter((item) => item.key !== entry.key),
        ].slice(0, CLOSED_TABS_LIMIT),
      )
    },
    /** Removes and returns the entry under `key`, or the newest one. */
    take(session: SessionRef, key?: string) {
      const entries = store.list(session)
      const entry = key === undefined ? entries[0] : entries.find((item) => item.key === key)
      if (entry)
        store.write(
          session,
          entries.filter((item) => item !== entry),
        )
      return entry
    },
  }
}
export type ClosedTabs = ReturnType<typeof createClosedTabs>

/** How a closing tab lists, or nothing when its panel says it cannot come back. Transient tabs list only when asked. */
export function closedEntry(key: string, panel: Panel, input: PanelProps): Omit<ClosedSideTab, "closed"> | undefined {
  const info = panel.closed?.(input)
  if (info === false) return
  if (!info && (panel.transient || input.tab.transient)) return
  return {
    key,
    title: info?.title ?? input.tab.title,
    icon: info?.icon ?? panel.mobile?.icon,
    file: input.tab.file,
    detail: info?.detail,
    data: info?.data,
  }
}
function memoryStore(): ClosedTabsStore {
  // A store per caller, read from handlers rather than rendered directly.
  const store = createStore<Record<string, readonly ClosedSideTab[]>>({})
  const entries = liveStore(store)
  const setEntries = createSetStore(store)
  return {
    list: (session) => entries[session.key] ?? [],
    write: (session, next) => setEntries(session.key, next),
  }
}
export type ClosedTabsModifier = "alt" | "shift" | "ctrl" | "meta"

/**
 * Dev builds only, while the design is evaluated: the held key that turns the side panel's "+" into a "Recently closed"
 * menu, from `localStorage["aicraft.dev.closedTabsModifier"]`. Off unless set.
 */
export function closedTabsModifier(): ClosedTabsModifier | undefined {
  if (!import.meta.env.DEV) return
  const value = localStorage.getItem("aicraft.dev.closedTabsModifier")
  return value === "alt" || value === "shift" || value === "ctrl" || value === "meta" ? value : undefined
}

/** Whether the swap waits for the pointer to rest on "+", or shows whenever the key is down. Hover unless the dev flag says "global". */
export function closedTabsSwap(): "hover" | "global" {
  return import.meta.env.DEV && localStorage.getItem("aicraft.dev.closedTabsSwap") === "global" ? "global" : "hover"
}

/** Whether an input event carries the modifier. */
export function hasModifier(event: KeyboardEvent | MouseEvent, modifier: ClosedTabsModifier) {
  if (modifier === "shift") return event.shiftKey
  if (modifier === "ctrl") return event.ctrlKey
  if (modifier === "meta") return event.metaKey
  return event.altKey
}

/**
 * Whether the modifier is held, from every key and pointer event's modifier state rather than counting presses, so key
 * repeat, a press made while another window had focus, and a release made elsewhere all settle. Leaving the window
 * releases it, since its keyup goes to another window.
 */
export function createModifierHeld(modifier: ClosedTabsModifier) {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    const update = (event: Event) => {
      if (event instanceof KeyboardEvent || event instanceof MouseEvent) setHeld(hasModifier(event, modifier))
    }
    const release = () => setHeld(false)
    const hide = () => {
      if (document.hidden) setHeld(false)
    }
    window.addEventListener("keydown", update, { capture: true })
    window.addEventListener("keyup", update, { capture: true })
    window.addEventListener("pointermove", update, { capture: true, passive: true })
    window.addEventListener("pointerdown", update, { capture: true, passive: true })
    window.addEventListener("blur", release)
    document.addEventListener("visibilitychange", hide)
    return () => {
      window.removeEventListener("keydown", update, { capture: true })
      window.removeEventListener("keyup", update, { capture: true })
      window.removeEventListener("pointermove", update, { capture: true })
      window.removeEventListener("pointerdown", update, { capture: true })
      window.removeEventListener("blur", release)
      document.removeEventListener("visibilitychange", hide)
    }
  }, [modifier])
  return held
}

/**
 * Whether a key event belongs to the side panel: its target is in it, or, when the target is the body because closing
 * the focused tab dropped focus, the user's last focus, click or key was. `focused` reads that last answer.
 */
export function createSideFocus() {
  const [last, setLast] = useState(false)
  const lastRef = useRef(last)
  lastRef.current = last
  useEffect(() => {
    const update = (event: Event) => setLast(inSide(event, lastRef.current))
    document.addEventListener("focusin", update, { capture: true })
    document.addEventListener("pointerdown", update, { capture: true })
    document.addEventListener("keydown", update, { capture: true })
    return () => {
      document.removeEventListener("focusin", update, { capture: true })
      document.removeEventListener("pointerdown", update, { capture: true })
      document.removeEventListener("keydown", update, { capture: true })
    }
  }, [])
  return Object.assign((event: Event) => inSide(event, lastRef.current), {
    focused: () => last,
  })
}

/** As in a browser: inside the side panel, ⌘1–8 select that side tab, ⌘9 the last one, and ⇧⌘[ and ⇧⌘] the previous and next. */
export function sideTabShortcuts(input: {
  keys: () => readonly string[]
  active: () => string | undefined
  select: (key: string) => void
  when: (event: KeyboardEvent) => boolean
}) {
  const shortcut = (id: string, keybind: string, target: () => string | undefined) => ({
    id,
    title: "",
    keybind,
    hidden: true,
    when: input.when,
    onSelect: () => {
      const key = target()
      if (key) input.select(key)
    },
  })
  return [
    ...Array.from(
      {
        length: 9,
      },
      (_, index) =>
        shortcut(`file.tab.${index + 1}`, `mod+${index + 1}`, () =>
          index === 8 ? input.keys().at(-1) : input.keys()[index],
        ),
    ),
    shortcut("file.tab.left", "mod+shift+[", () => adjacentTabKey([...input.keys()], input.active(), -1)),
    shortcut("file.tab.right", "mod+shift+]", () => adjacentTabKey([...input.keys()], input.active(), 1)),
  ]
}
function inSide(event: Event, fallback: boolean) {
  const target = event.target
  const placed =
    target instanceof Element && target !== document.body && target !== document.documentElement && target.isConnected
  return placed ? !!target.closest("#review-panel") : fallback
}
