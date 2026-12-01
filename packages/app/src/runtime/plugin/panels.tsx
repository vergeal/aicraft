/** @jsxImportSource react */
import { useMediaQuery } from "@aicraft/ui/use-media-query"
import { clsx } from "clsx";
import { JSX, useEffect, useRef } from "react";
import { Accessor } from "@aicraft/ui/react";
import { PanelContext } from "@aicraft/aix/gui/host";
import { createSetStore as nativeSetStore } from "@/runtime/persistence/set-store";
import { liveStore } from "@/runtime/persistence/live-store";
import { createStore, type Store } from "@aicraft/ui/state";
import { Schema } from "effect";
import { SESSION_REVIEW_V2_SIDEBAR_WIDTH_DEFAULT, SESSION_REVIEW_V2_SIDEBAR_WIDTH_MAX, SESSION_REVIEW_V2_SIDEBAR_WIDTH_MIN } from "@aicraft/session-ui/v2/session-review-v2";
import type { PanelFrame, PanelSidebar, MountedSession, SessionScreen } from "@aicraft/aix/gui";
import { BuiltinPanel, type BuiltinPanelTab } from "@aicraft/aix/gui/builtin";
import { sessionTabPane, type SessionPane, type SessionTabs } from "@/shell/state/session-tabs";
import { Persist, usePersisted } from "@/runtime/persistence/storage";
import { Persistence } from "@/runtime/persistence/schema";
import { usePluginHost } from "./host";
import { Contribution } from "./render";
import { usePluginAttachment } from "./attachment";
import { legacyKeys, panelKey } from "./panel-keys";
import { closedEntry, createSideFocus, type ClosedTabs } from "./closed-tabs";
type Tabs = {
  tabs: SessionTabs;
  all: string[];
  active: string | undefined;
  setAll(all: string[]): void;
  setActive(tab: string | undefined): void;
  close(tab: string): void;
  remap(rewrite: (tab: string) => string): void;
};
/** The three panes a region splits into, in strip order. */
const PANES = ["side", "split", "bottom"] as const;

export type RegionEntry = {
  readonly key: string;
  readonly plugin: string;
  readonly tab: BuiltinPanelTab;
  readonly provider: BuiltinPanel;
};

/** One pane of the region: its tabs, in strip order, and the tab it shows. */
export type RegionPane = {
  readonly id: SessionPane;
  /** Every tab listed in the pane, stored or not. */
  readonly entries: RegionEntry[];
  /** Drawn strip order by key. Renders iterate keys so a provider's fresh tab objects never remount a trigger. */
  readonly keys: string[];
  readonly active: string | undefined;
  readonly selected: RegionEntry | undefined;
  /** A plugin's tab ids stored in this pane. */
  readonly openFor: (plugin: string) => string[];
  readonly lead: () => boolean;
};
const SidebarState = Persistence.struct({
  sidebarOpened: Schema.Boolean,
  sidebarWidth: Schema.Finite.check(Schema.isBetween({
    minimum: SESSION_REVIEW_V2_SIDEBAR_WIDTH_MIN,
    maximum: SESSION_REVIEW_V2_SIDEBAR_WIDTH_MAX
  })),
  expandMode: Schema.Literals(["expand", "collapse"])
});

/**
 * The inner sidebar preference every side panel shares. The key predates plugins. `Layout.sidebar` reads it while
 * the session screen that created it is mounted.
 */
export function createPanelSidebar(): PanelSidebar {
  // Resolved once per render, not inside the effect: a hook call there is an invalid hook call, and the sidebar
  // registration is what threw out of `SessionScreenContent`.
  const attachment = usePluginAttachment();
  const [store, setStore, , ready] = usePersisted(Persist.global("review-panel-v2"), SidebarState, {
    sidebarOpened: true,
    sidebarWidth: SESSION_REVIEW_V2_SIDEBAR_WIDTH_DEFAULT,
    expandMode: "collapse"
  });
  const sidebar: PanelSidebar = {
    opened: () => store.sidebarOpened,
    width: () => store.sidebarWidth,
    transition: ready,
    resize: width =>
      setStore(
        "sidebarWidth",
        Math.min(SESSION_REVIEW_V2_SIDEBAR_WIDTH_MAX, Math.max(SESSION_REVIEW_V2_SIDEBAR_WIDTH_MIN, width)),
      ),
    toggle: () => setStore("sidebarOpened", (opened: boolean) => !opened)
  };
  useEffect(() => {
    return attachment.sidebar(sidebar);
  }, []);
  return sidebar;
}

/**
 * Every panel plugins offer in one region of the routed session, merged with the stored strip. `view` returns the
 * routed session's object, a new one per routed session.
 */
export function createRegion(input: {
  region: BuiltinPanel["region"];
  view: MountedSession;
  screen: SessionScreen;
  tabs: Tabs;
  closed: ClosedTabs;
  /** Opens and selects a stored tab by key, as a reopened tab whose panel has no `restore` comes back. */
  open: (key: string) => void;
  /** Whether the side region is open, and the user's toggle for it. */
  side: {
    opened(): boolean;
    toggle(): void;
  };
  /** Runs when a close leaves no stored tab and no New tab, in the same batch as the close. */
  onEmptied?: () => void;
  /** Runs work that forces a layout, like moving focus, once the region's open motion lands. */
  settled?: (run: () => void) => void;
}) {
  const settled = input.settled ?? ((run: () => void) => run());
  // The text field focus left when the user opened the side region, which a close from inside it returns to.
  let returnFocus: HTMLElement | undefined;
  const host = usePluginHost();
  const stored = () => input.tabs.all;
  const providers = host.items(BuiltinPanel).filter(item => item.value.region === input.region);

  // Reuses the previous row object while the panel returns the same tab and the same
  // provider, so a fresh list from `provider.list` does not remount a trigger.
  const priorEntries = useRef<RegionEntry[]>([]);
  const entries = (() => {
    const prior = new Map(priorEntries.current.map(entry => [entry.key, entry]));
    const next = providers.flatMap(item => {
      const prefix = `${item.plugin}:`;
      const open = stored().flatMap(key => key.startsWith(prefix) ? [key.slice(prefix.length)] : []);
      return item.value.list(panelInput(input.view, input.screen, {
        open
      })).map((tab): RegionEntry => {
        const key = panelKey(item.plugin, tab.id);
        const existing = prior.get(key);
        if (existing && existing.tab === tab && existing.provider === item.value) return existing;
        return {
          key,
          plugin: item.plugin,
          tab,
          provider: item.value
        };
      });
    });
    priorEntries.current = next;
    return next;
  })();
  const byKey = new Map(entries.map(entry => [entry.key, entry]));

  // Rewrites stored keys once their panel is present: keys stored before plugins (e.g. "context") or under an
  // plugin's earlier id, and ids a panel writes more than one way. Duplicates collapse, so one file stored two ways
  // is one tab.
  useEffect(() => {
    const legacy = legacyKeys(providers);
    const normalizers = providers.flatMap(item => item.value.normalize ? [item] : []);
    if (legacy.size === 0 && normalizers.length === 0) return;
    const rewrite = (key: string) => {
      const moved = legacy.get(key);
      if (moved) return moved;
      const item = normalizers.find(provider => key.startsWith(`${provider.plugin}:`));
      if (!item?.value.normalize) return key;
      return panelKey(item.plugin, item.value.normalize(panelInput(input.view, input.screen, {
        id: key.slice(item.plugin.length + 1)
      })));
    };

    // remap reads the stored tabs and writes nothing once every key is canonical, so this settles in one rerun.
    input.tabs.remap(rewrite);
  }, [providers]);

  // Transient panels are not restored: their stored keys leave once the panel stops listing them.
  useEffect(() => {
    const listed = new Set(entries.map(entry => entry.key));
    const transient = providers.flatMap(item => item.value.transient ? [`${item.plugin}:`] : []);
    if (transient.length === 0) return;
    const all = stored();
    const next = all.filter(key => listed.has(key) || !transient.some(prefix => key.startsWith(prefix)));
    if (next.length !== all.length) input.tabs.setAll(next);
  }, [entries, providers]);
  const strip = (() => {
    const listed = stored().flatMap(key => {
      const entry = byKey.get(key);
      return entry && !entry.tab.pinned ? [entry] : [];
    });
    return [...entries.filter(entry => entry.tab.pinned), ...listed.filter(entry => entry.tab.first), ...listed.filter(entry => !entry.tab.first)];
  })();

  // A pinned tab shows in the side pane. A listed tab the strip does not store, e.g. a terminal another session opened,
  // belongs with its plugin's last stored tab, so a grouped render stays in one pane.
  const paneOf = (entry: RegionEntry): SessionPane => {
    const tabs = input.tabs.tabs;
    if (entry.tab.pinned) return "side";
    if (tabs.all.includes(entry.key)) return sessionTabPane(tabs, entry.key);
    const sibling = tabs.all.findLast(key => key.startsWith(`${entry.plugin}:`));
    return sibling ? sessionTabPane(tabs, sibling) : "side";
  };
  const paneOfKey = (key: string) => {
    const entry = byKey.get(key);
    return entry ? paneOf(entry) : sessionTabPane(input.tabs.tabs, key);
  };

  // Narrow screens never select a transient tab: a stored one falls back like a missing tab.
  const desktop = useMediaQuery("(min-width: 768px)");
  const active = (() => {
    const value = input.tabs.active;
    if (value && strip.some(entry => entry.key === value && (desktop || !entry.tab.transient))) return value;
    const eligible = strip.filter(entry => paneOf(entry) === "side" && entry.tab.fallback && (desktop || !entry.tab.transient));
    return [...eligible.filter(entry => !entry.tab.pinned && !entry.tab.first), ...eligible.filter(entry => !entry.tab.pinned && entry.tab.first), ...eligible.filter(entry => entry.tab.pinned)][0]?.key;
  })();

  // Focus follows the selected tab, including the selection the region mounts with.
  const focusKey = useRef<string | undefined>(undefined)
  useEffect(() => {
    const restored = focusKey.current !== undefined
    focusKey.current = active
    const entry = active ? byKey.get(active) : undefined
    if (entry) entry.provider.focus?.(panelInput(input.view, input.screen, { tab: entry.tab, restored }))
  }, [active, byKey, input.view, input.screen])
  // Each pane's strip is derived from the same inputs on every render; nothing here is state.
  const createPane = (pane: SessionPane): RegionPane => {
    const paneStrip = strip.filter(entry => paneOf(entry) === pane)
    const drawn = paneStrip.filter(entry => !entry.tab.hidden)
    const paneActive = (() => {
      if (active && paneStrip.some(entry => entry.key === active)) return active
      const shown = input.tabs.tabs.selected?.[pane]
      if (shown && paneStrip.some(entry => entry.key === shown && (desktop || !entry.tab.transient))) return shown
      if (pane !== "side") return paneStrip[0]?.key
      const eligible = paneStrip.filter(entry => entry.tab.fallback && (desktop || !entry.tab.transient))
      return [...eligible.filter(entry => !entry.tab.pinned && !entry.tab.first), ...eligible.filter(entry => !entry.tab.pinned && entry.tab.first), ...eligible.filter(entry => entry.tab.pinned)][0]?.key
    })()
    return {
      id: pane,
      entries: paneStrip,
      keys: drawn.map(entry => entry.key),
      active: paneActive,
      selected: paneActive ? byKey.get(paneActive) : undefined,
      openFor: (plugin: string) =>
        stored().flatMap(key =>
          key.startsWith(`${plugin}:`) && sessionTabPane(input.tabs.tabs, key) === pane
            ? [key.slice(plugin.length + 1)]
            : [],
        ),
      lead: () => !!drawn.find(entry => !entry.tab.pinned)?.tab.first
    };
  };
  const panes: Record<SessionPane, RegionPane> = {
    side: createPane("side"),
    split: createPane("split"),
    bottom: createPane("bottom")
  };
  const activePane = (() => {
    const entry = byKey.get(active ?? "");
    return entry ? paneOf(entry) : "side";
  })();

  // The host's new tab views, each listing the launchers in a pane until the user closes it or a tab selected from it
  // replaces it. They belong to the session they opened in. A split or bottom pane closes with its last tab, and its
  // New tabs go with it.
  type NewTab = {
    id: string;
    pane: SessionPane;
    session: string;
  };
  const stateStore = useRef<Store<{
    adding: NewTab[];
    // The New tab each pane shows over its selected tab; none shows the selected tab.
    chosen: Partial<Record<SessionPane, string>>;
  }> | undefined>(undefined)
  if (!stateStore.current)
    stateStore.current = createStore<{
      adding: NewTab[];
      // The New tab each pane shows over its selected tab; none shows the selected tab.
      chosen: Partial<Record<SessionPane, string>>;
    }>({
      adding: [],
      chosen: {}
    });
  const store = stateStore.current;
  const state = liveStore(store);
  const setState = nativeSetStore(store);
  // The New tab ids stay unique for the region's lifetime; a counter reset per render handed out duplicates, so two
  // New tabs could share an id and one of them could never be chosen.
  const serial = useRef(0);
  const live = (value: NewTab) => value.session === input.view.key && (value.pane === "side" || panes[value.pane].keys.length > 0);
  const newTabs = (pane: SessionPane) => state.adding.filter(value => value.pane === pane && live(value));

  // A pane with no tab of its own shows its newest New tab.
  const shownNewTab = (pane: SessionPane) => {
    const list = newTabs(pane);
    const chosen = list.find(value => value.id === state.chosen[pane]);
    if (chosen) return chosen;
    if (panes[pane].active !== undefined) return undefined;
    return list.at(-1);
  };
  useEffect(() => {
    if (state.adding.some(value => !live(value)))
      setState("adding", (list: NewTab[]) => list.filter(live))
  }, [state.adding, input.view])

  // A tab that selects itself while a New tab shows replaces that New tab, as one a launcher in it opens does. The other
  // New tabs stay. Selecting a tab in the strip unchooses the New tab first, and the pane falling back to another tab
  // after its selected tab closes or moves away keeps it.
  const paneSnapshots = PANES.map(pane => ({
    pane,
    key: panes[pane].active,
    keys: panes[pane].keys,
    chosen: state.chosen[pane],
    shown: shownNewTab(pane)?.id,
  }))
  const previousPanes = useRef<typeof paneSnapshots | undefined>(undefined)
  useEffect(() => {
    const previous = previousPanes.current
    previousPanes.current = paneSnapshots
    if (!previous) return
    previous.forEach((prev, index) => {
      const next = paneSnapshots[index]!
      if (!prev.shown || !next.key || next.key === prev.key || next.chosen !== prev.chosen) return
      if (prev.key && !next.keys.includes(prev.key)) return
      setState("adding", (list: NewTab[]) => list.filter(value => value.id !== prev.shown))
    })
  })
  const empty = strip.length === 0;

  // Focus leaves before the close starts, back to where it was; otherwise the panel hands it to its toggle.
  const giveBackFocus = () => {
    const inside = !!document.getElementById("review-panel")?.contains(document.activeElement);
    const back = returnFocus;
    returnFocus = undefined;
    if (inside && back?.isConnected) back.focus({
      preventScroll: true
    });
  };

  // Emptying the region closes it, so focus goes back as the user's own close would give it.
  const emptied = () => {
    giveBackFocus();
    input.onEmptied?.();
  };

  // Closing the shown New tab shows the New tab after it, else the one before, as a browser does. Closing the last New
  // tab of a strip with no tabs closes the region, as closing its last tab does.
  const dismissNewTab = (id: string) => (() => {
    const closing = state.adding.find(value => value.id === id);
    if (closing && state.chosen[closing.pane] === id) {
      const list = newTabs(closing.pane);
      const index = list.findIndex(value => value.id === id);
      setState("chosen", closing.pane, (list[index + 1] ?? list[index - 1])?.id);
    }
    setState("adding", (list: NewTab[]) => list.filter(value => value.id !== id));
    if (empty && !state.adding.some(live)) emptied();
  })();
  return {
    /** Whether a key event belongs to the side region rather than the session around it. */
    focus: createSideFocus(),
    entries,
    /** The drawn strip of the pane that holds the selected tab, by key. */
    keys: panes[activePane].keys,
    /** The strip holds no tab, hidden ones included. */
    empty,
    entry: (key: string) => byKey.get(key),
    active,
    selected: active ? byKey.get(active) : undefined,
    pane: (pane: SessionPane) => panes[pane],
    paneOf: paneOfKey,
    wide: providers.some(item => item.value.wide),
    /** A plugin's tab ids in the stored strip. */
    openFor: (plugin: string) => stored().flatMap(key => key.startsWith(`${plugin}:`) ? [key.slice(plugin.length + 1)] : []),
    /** Selects a tab and shows it over the New tab its pane showed, which stays in the strip. */
    select(key: string) {
      ;
      (() => {
        setState("chosen", paneOfKey(key), undefined);
        input.tabs.setActive(key);
      })();
    },
    /** The live new tab views of a pane, in strip order. */
    newTabs,
    /** The new tab view a pane shows: the chosen one, else the newest while the pane selects no tab. */
    shownNewTab,
    newTab: (pane: SessionPane) => shownNewTab(pane) !== undefined,
    selectNewTab(pane: SessionPane, id: string) {
      setState("chosen", pane, id);
    },
    /** Adds a new tab view in a pane, by default the one holding the selected tab, and shows it. */
    openNewTab(pane: SessionPane = activePane) {
      const id = `new:${++serial.current}`;
      (() => {
        setState("adding", (list: NewTab[]) => [...list, {
          id,
          pane,
          session: input.view.key
        }]);
        setState("chosen", pane, id);
      })();
    },
    dismissNewTab,
    /** Closes the shown new tab view in the given or active pane; returns whether one was showing. */
    closeNewTab(pane: SessionPane = activePane) {
      const value = shownNewTab(pane);
      if (!value) return false;
      dismissNewTab(value.id);
      return true;
    },
    /** Opens or closes the side region for the user. Opening moves focus into it once it lands; closing gives focus back. */
    toggle() {
      const side = input.side;
      const focused = document.activeElement;
      if (side.opened()) {
        giveBackFocus();
        side.toggle();
        return;
      }
      returnFocus = focused instanceof HTMLElement && (focused.isContentEditable || /^(INPUT|TEXTAREA)$/.test(focused.tagName)) ? focused : undefined;
      side.toggle();
      const key = active;
      const entry = key ? byKey.get(key) : undefined;
      if (entry) entry.provider.enter?.(panelInput(input.view, input.screen, {
        tab: entry.tab
      }));
      settled(() => {
        const root = document.getElementById("review-panel");
        if (root && !root.contains(document.activeElement)) root.focus({
          preventScroll: true,
          focusVisible: false
        });
      });
    },
    close(key: string) {
      const entry = byKey.get(key);
      const last = stored().length === 1 && stored()[0] === key;
      const closed = entry && closedEntry(key, entry.provider, panelInput(input.view, input.screen, {
        tab: entry.tab
      }));
      if (closed) input.closed.push(input.view, closed)
      // New tabs left in the strip keep the region open.
      ;
      (() => {
        input.tabs.close(key);
        if (last && !state.adding.some(live)) emptied();
      })();
      if (entry) entry.provider.close?.(panelInput(input.view, input.screen, {
        tab: entry.tab
      }));
    },
    /**
     * The session's closed files that are not open again, newest first, as "Recently closed" lists them. ⌘⇧T still
     * reopens the newest closed tab of any kind.
     */
    recent: (() => {
      const open = new Set(stored());
      return input.closed.list(input.view).filter(entry => !!entry.file && !open.has(entry.key));
    })(),
    /** Brings back the closed tab under `key`, or the newest one. */
    reopen(key?: string) {
      const entry = input.closed.take(input.view, key);
      if (!entry) return;
      const plugin = entry.key.slice(0, entry.key.indexOf(":"));
      const provider = providers.find(item => item.plugin === plugin)?.value;
      if (!provider?.restore) return input.open(entry.key);
      provider.restore({
        session: input.view,
        screen: input.screen,
        id: entry.key.slice(plugin.length + 1),
        data: entry.data
      });
    }
  };
}
export type Region = ReturnType<typeof createRegion>;

/**
 * Grouped content stays mounted while any member is listed; other tabs mount only while selected, and the last one
 * stays mounted, hidden, while the pane selects nothing.
 */
export function RegionContent(props: {
  pane: RegionPane;
  view: MountedSession;
  screen: SessionScreen;
  frame: Omit<PanelFrame, "visible" | "open"> & {
    shown: Accessor<boolean>;
  };
}) {
  const groups = Array.from(new Set(props.pane.entries.flatMap(entry => (entry.tab.group ? [groupKey(entry)] : []))))

  // A switch to a session with nothing open in this pane keeps the last tab, so switching back shows it again instead of
  // tearing down and building a panel such as the review, its file tree and diffs, on every switch. Closing a tab in
  // the same session still unmounts it.
  const kept = useRef<{ key: string | undefined; session: string } | undefined>(undefined)
  const selected = props.pane.selected
  const entry = selected && !selected.tab.group ? selected : undefined
  if (!(entry === undefined && kept.current?.session !== props.view.key)) {
    kept.current = { key: entry?.key, session: props.view.key }
  }
  const single = kept.current?.key
  const shown = props.pane.selected?.key === single

  return (
    <>
      {groups.map(group => (
        <PanelGroup
          key={group}
          group={group}
          pane={props.pane}
          view={props.view}
          screen={props.screen}
          frame={props.frame}
        />
      ))}
      {single && <SinglePanel pane={props.pane} view={props.view} screen={props.screen} frame={props.frame} shown={shown} />}
    </>
  )
}

/**
 * One group of tabs in a pane. The last selected member keeps rendering while the
 * group is hidden, so returning to the group reuses its panel instead of rebuilding it.
 */
function PanelGroup(props: {
  group: string
  pane: RegionPane
  view: MountedSession
  screen: SessionScreen
  frame: Omit<PanelFrame, "visible" | "open"> & { shown: Accessor<boolean> }
}) {
  const selected = props.pane.selected
  const members = props.pane.entries.filter(entry => groupKey(entry) === props.group)
  const member = (selected && groupKey(selected) === props.group ? selected : undefined) ?? members[0]
  const active = !!selected && groupKey(selected) === props.group
  if (!member) return null
  return (
    <div
      id={member.tab.dom?.panel}
      role="tabpanel"
      aria-labelledby={active && !member.tab.hidden ? member.tab.dom?.tab : undefined}
      data-slot="tabs-content"
      className={clsx("h-full min-h-0 overflow-hidden", { hidden: !active })}
      inert={!active || undefined}
    >
      <PanelContext.Provider
        value={{
          ...props.frame,
          visible: () => props.frame.shown() && active,
          open: () => props.pane.openFor(member.plugin),
        }}
      >
        <Contribution plugin={member.plugin}>
          {() =>
            member.provider.render(
              panelInput(props.view, props.screen, {
                get tab() {
                  return member.tab
                },
              }),
            )
          }
        </Contribution>
      </PanelContext.Provider>
    </div>
  )
}

/**
 * The pane's single panel. It leaves the pane's flow and is skipped while hidden, so
 * showing it again reuses its style and layout; skipped content takes neither focus nor
 * the pointer, and unlike `inert`, flipping it restyles nothing inside.
 */
function SinglePanel(props: {
  pane: RegionPane
  view: MountedSession
  screen: SessionScreen
  frame: Omit<PanelFrame, "visible" | "open"> & { shown: Accessor<boolean> }
  shown: boolean
}) {
  const entry = props.pane.entries.find(item => item.key === props.pane.selected?.key)
  if (!entry) return null
  return (
    <div
      id={entry.tab.dom?.panel}
      role="tabpanel"
      aria-labelledby={entry.tab.hidden ? undefined : entry.tab.dom?.tab}
      tabIndex={entry.tab.tabbable ? 0 : undefined}
      data-slot="tabs-content"
      className={clsx("flex flex-col h-full overflow-hidden contain-strict", {
        "absolute inset-0 [content-visibility:hidden]": !props.shown,
      })}
      aria-hidden={!props.shown || undefined}
    >
      <PanelContext.Provider
        value={{
          ...props.frame,
          visible: () => props.frame.shown() && props.shown,
          open: () => props.pane.openFor(entry.plugin),
        }}
      >
        <Contribution plugin={entry.plugin}>
          {() =>
            entry.provider.render(
              panelInput(props.view, props.screen, {
                get tab() {
                  return entry.tab
                },
              }),
            )
          }
        </Contribution>
      </PanelContext.Provider>
    </div>
  )
}
function groupKey(entry: RegionEntry) {
  return `${entry.plugin}/${entry.tab.group ?? entry.key}`;
}

/** Keeps session and tab getters live while the owning screen stays constant. Spreading would snapshot getters. */
function panelInput<T extends object>(view: MountedSession, screen: SessionScreen, fields: T): T & {
  session: MountedSession
  screen: SessionScreen
} {
  return {
    session: view,
    screen,
    ...fields,
  }
}

/** Renders one panel as a narrow-screen view. */
export function MobilePanel(props: {
  entry: RegionEntry;
  view: MountedSession;
  screen: SessionScreen;
  sidebar: PanelSidebar;
  visible: boolean;
  open: Accessor<readonly string[]>;
}): JSX.Element {
  return <PanelContext.Provider value={{
    visible: () => props.visible,
    present: () => props.visible,
    placement: () => "mobile",
    reserve: () => false,
    animate: () => true,
    sidebar: props.sidebar,
    open: props.open
  }}>
      <Contribution plugin={props.entry.plugin}>
        {() => props.entry.provider.render(panelInput(props.view, props.screen, {
        get tab() {
          return props.entry.tab;
        }
      }))}
      </Contribution>
    </PanelContext.Provider>;
}