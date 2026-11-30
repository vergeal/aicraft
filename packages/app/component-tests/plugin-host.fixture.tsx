/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import type { PluginInfo, SessionMessageInfo } from "@aicraft/client/promise"
import { DialogProvider } from "@aicraft/ui/context/dialog"
import { Menu } from "@aicraft/ui/menu"
import {
  Panel,
  type Appearance,
  type App,
  type Keybinds,
  type MountedSession,
  type Router,
  type Servers,
  type SessionScreen,
  type Ipc,
  type IpcClient,
  type IpcSpec,
  type Plugin,
  type Storage,
  type StoreOptions,
  type Workspaces,
} from "@aicraft/aix/gui"
import type { BuiltinLayout, BuiltinLocale } from "@aicraft/aix/gui/builtin"
import { createElement, Fragment, useEffect, useState, type ReactNode } from "react"
import { Toast } from "@aicraft/ui/toast"
import { createStore, mutate } from "@aicraft/ui/state"
import { useStoreValue } from "@aicraft/ui/state/react"
import { ErrorBoundary, ParentProps } from "@aicraft/ui/react"
import { Schema } from "effect"
import { PlatformProvider, type Platform } from "@/runtime/platform/platform"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { ServerScope } from "@/runtime/server/scope"
import { PluginHostProvider, usePluginHost, type HostApiFactories, type PluginInput } from "../src/runtime/plugin/host"
import { createHostApis } from "../src/runtime/plugin/host-apis"
import type { Bridge, Entry } from "@aicraft/aix/gui/host"
import { createRegion, RegionContent } from "../src/runtime/plugin/panels"
import { useSessionScreenLayout } from "../src/session/screen-layout"
import type { SessionModel } from "../src/session/model"
import { createClosedTabs } from "../src/runtime/plugin/closed-tabs"
import { PluginLinks, PluginSlot, PluginThemes } from "../src/runtime/plugin/render"
import { Markdown } from "@aicraft/session-ui/markdown"
import { ThemeProvider, useTheme } from "@aicraft/ui/theme/context"
import { persistedHandle } from "../src/runtime/plugin/stores"
import { LanguageProvider } from "../src/runtime/i18n/language"
import { ExtensionPlugins } from "../src/runtime/plugin/extension-plugins"
import { SessionPluginPills } from "../src/session/composer/plugin-pills"
import { ui } from "../src/runtime/plugin/ui"
export {
  bindPlugin,
  usePlugin,
  CodeBlock,
  CodeBlockAction,
  ComposerPill,
  Contract,
  Ipc,
  Panel,
  Slot,
  Store,
  Theme,
} from "@aicraft/aix/gui"
export { Schema }
type PluginHost = ReturnType<typeof usePluginHost>

/** What the app interface hands the real host APIs when it mounts. */
type Interface = Parameters<ReturnType<typeof createHostApis>["attach"]>[0]

/** The host APIs a mounted fixture created, once it rendered. */
type Captured = {
  apis?: ReturnType<typeof createHostApis>
}

/** A value the fixture's storage holds as JSON. */
type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | {
      readonly [key: string]: Json
    }
/** The React factories a test's plugin code uses where the Solid build wrote components as plain data. */
export { createElement, Fragment, useEffect, useState }
export { useKeyed, useLatest } from "@aicraft/aix/gui"
/**
 * Mounts a React tree and returns the disposer. Rendering is flushed synchronously, so a test can read the result of
 * `render` immediately, as it could with the Solid renderer this replaced.
 */
function render(node: ReactNode, container: HTMLElement) {
  const root = createRoot(container)
  flushSync(() => root.render(node))
  return () => root.unmount()
}

/**
 * A value a test drives from outside React and the tree reads during render.
 *
 * Solid's signals worked anywhere; React's state lives in a component. A fixture keeps its inputs here, renders a
 * component that subscribes with `useStoreValue`, and the test's setters update the store.
 */
function externalValue<T>(initial: T) {
  const store = createStore({ value: initial })
  return {
    store,
    get: () => store.getState().value,
    set: (next: T) => store.setState({ value: next }),
  }
}

const layout: BuiltinLayout = {
  narrow: () => false,
  ready: () => true,
  open() {},
  close() {},
  toggle() {},
  hide() {},
  state: () => "closed",
  stored: () => [],
  side: {
    opened: () => false,
    toggle() {},
    menu: () => [],
    width: () => undefined,
    resize() {},
  },
  sidebar: {
    opened: () => true,
  },
  scroll: {
    get: () => undefined,
    set() {},
  },
  settings() {},
  project() {},
  draft() {},
  command() {},
}
const about: App = {
  name: "opencode",
  version: "",
  channel: "dev",
  platform: "desktop",
  packaged: false,
}
const locale: BuiltinLocale = {
  locale: () => "en",
  direction: () => "ltr",
  setDirection() {},
}
const appearance: Appearance = {
  font: () => "monospace",
  mode: () => "light",
}
const router: Router = {
  routing: () => false,
  path: () => "/",
}
const keybinds: Keybinds = {
  keybind: () => [],
  keys: (bind) => bind.split("+"),
  matches: () => false,
}
const servers: Servers = {
  list: () => [],
  get: () => undefined,
}
const workspaces: Workspaces = {
  on: () => () => undefined,
}

/** Every HostApi faked at its boundary, with the given storage; `ui` is the app's own components, which have none. */
function fakeApis(storage: (plugin: string) => Storage): HostApiFactories {
  return {
    app: () => about,
    locale: () => locale,
    appearance: () => appearance,
    router: () => router,
    keybinds: () => keybinds,
    servers: () => servers,
    workspaces: () => workspaces,
    desktop: () => undefined,
    sessions: () => ({
      list: () => [],
      current: () => undefined,
    }),
    screen: () => ({
      current: () => undefined,
    }),
    layout: () => layout,
    storage,
    system: () => ({
      copy: async () => {},
      save: async () => false,
      openExternal() {},
    }),
    embeds: () => ({
      View: () => <div />,
      capture: async () => undefined,
    }),
    toast: () => ({
      show: () => ({
        dismiss() {},
      }),
      progress: () => ({
        update() {},
        done() {},
      }),
    }),
    tabs: () => ({
      list: () => [],
      open() {},
      focus() {},
      move() {},
      close() {},
    }),
    attention: () => ({
      notify: async () => ({
        notification: false,
        sound: false,
      }),
    }),
    commands: () => ({
      run: () => false,
      list: () => [],
    }),
    inbox: () => ({
      publish: async () => "",
    }),
    log: () => ({
      write: () => {},
    }),
    ui: () => ui,
  }
}

/** The fake HostApis' app interface, which is always mounted: a dialog shows at once. */
function mounted(run: () => void) {
  run()
  return () => undefined
}

/** Storage that no test of `mountPluginHost` reads. */
const unused = (): Storage => {
  throw new Error("The fixture plugin reads no storage")
}

/** Resolves once `check` holds, checking every frame; rejects after five seconds. */
export async function until(check: () => boolean) {
  const deadline = performance.now() + 5000
  while (!check()) {
    if (performance.now() > deadline) throw new Error("The fixture never reached the expected state")
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}

/** Mounts the real plugin host with one plugin whose every renderer load settles when the test says so. */
export function mountPluginHost() {
  const loads: PromiseWithResolvers<{
    default: Plugin.Setup<Entry>
  }>[] = []
  const disabled = externalValue<ReadonlySet<string>>(new Set())
  const hosts: PluginHost[] = []
  const container = document.createElement("div")
  document.body.appendChild(container)
  function Capture() {
    hosts.push(usePluginHost())
    return null
  }
  function Fixture() {
    const current = useStoreValue(disabled.store)
    return (
      <LanguageProvider locale="en">
        <DialogProvider>
          <PluginHostProvider
            definitions={() => [
              {
                id: "fixture",
                windowEntry: () => {
                  const load = Promise.withResolvers<{
                    default: Plugin.Setup<Entry>
                  }>()
                  loads.push(load)
                  return load.promise
                },
              },
            ]}
            disabled={() => current.value}
            apis={fakeApis(unused)}
            whenMounted={mounted}
          >
            <Capture />
          </PluginHostProvider>
        </DialogProvider>
      </LanguageProvider>
    )
  }
  const dispose = render(<Fixture />, container)
  return {
    unmount: () => {
      dispose()
      container.remove()
    },
    /** Resolves the nth renderer load (the first by default) with this setup. */
    load: (setup: Plugin.Setup<Entry>, index = 0) =>
      loads[index].resolve({
        default: setup,
      }),
    /** Rejects the nth renderer load. */
    fail: (index: number, cause: unknown) => loads[index].reject(cause),
    /** Renderer loads requested so far. */
    count: () => loads.length,
    reload: () => hosts[0]?.reload("fixture"),
    disable: () => disabled.set(new Set(["fixture"])),
    enable: () => disabled.set(new Set<string>()),
    status: () => hosts[0]?.status("fixture"),
    /** Contributions the host holds for a registry; readable after the host unmounts. */
    entries: (registry: string) => hosts[0]?.state.entries[registry]?.length ?? 0,
  }
}

/**
 * Mounts the real host over these definitions, before any session mounts, with the HostApis faked at their
 * boundary. Storage is the real persisted store of a desktop window whose reads wait until `release()`; `stored` seeds
 * it. Renders the `window.bottom` slot once the startup gate opens.
 */
export function mountPlugins(input: {
  definitions: readonly Entry[]
  disabled?: readonly string[]
  bridge?: Bridge
  stored?: Readonly<Record<string, Json>>
  /** Shows the production Extensions › Plugins rows of the desktop app's own server, which lists these plugins. */
  plugins?: readonly PluginInfo[]
  /** The client of an Ipc while main provides it, as a desktop window's bridge reports it. Omitted: the web. */
  ipc?: (token: Ipc) => IpcClient<IpcSpec> | undefined
  /** Whether main failed to answer the window's subscribe to an Ipc. */
  ipcFailed?: (token: Ipc) => boolean
  /** What a plugin's GUI reads of its server plugin. Omitted: every plugin is a built-in. */
  plugin?: (id: string) => PluginInput | undefined
}) {
  const held = Promise.withResolvers<void>()
  const saved = {
    ...input.stored,
  }
  const disabled = externalValue<ReadonlySet<string>>(new Set(input.disabled ?? []))
  const definitions = externalValue<readonly Entry[]>(input.definitions)
  const hosts: PluginHost[] = []
  const container = document.createElement("div")
  document.body.appendChild(container)
  const platform: Platform = {
    platform: "desktop",
    plugins: input.bridge,
    windowID: "plugin-host-fixture",
    openExternal: () => undefined,
    openDirectoryPickerDialog: async () => null,
    restart: async () => undefined,
    notify: async () => undefined,
    storage: () => ({
      getItem: async (key: string) => {
        await held.promise
        return key in saved ? JSON.stringify(saved[key]) : null
      },
      setItem: async (key: string, value: string) => {
        saved[key] = JSON.parse(value)
      },
      removeItem: async () => undefined,
    }),
  }
  const storage = (plugin: string): Storage => ({
    store<S extends Schema.ConstraintCodec<object, unknown>>(key: string, options: StoreOptions<S>) {
      const pair = persisted(Persist.global(`plugin.${plugin}.${key}`), options.schema, options.initial, platform)
      return persistedHandle({
        store: pair[0],
        set: pair[1],
        init: pair[3].promise,
      })
    },
    memory: (_key, options) => {
      const store = createStore(options.initial)
      return [store, (mutation) => mutate(store, mutation)] as const
    },
    remove() {},
  })
  function Capture() {
    const host = usePluginHost()
    hosts.push(host)
    if (!host.ready) return null
    return (
      <>
        {input.plugins && (
          <div data-testid="extension-plugins">
            <ExtensionPlugins plugins={input.plugins} own />
          </div>
        )}
        <PluginSlot at="window.bottom" input={{}} />
      </>
    )
  }

  // Errors that escape the host to the boundary above it, which in the app replaces the whole window.
  const escaped: string[] = []
  function Fixture() {
    const current = useStoreValue(definitions.store)
    const off = useStoreValue(disabled.store)
    return (
      <ErrorBoundary
        fallback={(error) => {
          escaped.push(String(error))
          return null
        }}
      >
        <PlatformProvider value={platform}>
          <LanguageProvider locale="en">
            <DialogProvider>
              {/* With a bridge, main's plugin manager holds the enable settings, as in a desktop window. */}
              <PluginHostProvider
                definitions={() => current.value}
                disabled={input.bridge ? undefined : () => off.value}
                bridge={input.bridge}
                apis={fakeApis(storage)}
                whenMounted={mounted}
                ipc={input.ipc}
                ipcFailed={input.ipcFailed}
                plugin={input.plugin}
              >
                <Capture />
              </PluginHostProvider>
            </DialogProvider>
          </LanguageProvider>
        </PlatformProvider>
      </ErrorBoundary>
    )
  }
  const dispose = render(<Fixture />, container)
  return {
    container,
    unmount: () => {
      dispose()
      container.remove()
    },
    /** What the window has written to storage, seeded with `stored`. */
    saved: () => ({
      ...saved,
    }),
    /** Lets the held storage reads answer. */
    release: () => held.resolve(),
    disable: (ids: readonly string[]) => disabled.set(new Set(ids)),
    /** Replaces the definitions, as plugin GUIs join, reload and leave. */
    define: (next: readonly Entry[]) => definitions.set(next),
    reload: (id: string) => hosts[0]?.reload(id),
    ready: () => hosts[0]?.ready ?? false,
    status: (id: string) => hosts[0]?.status(id),
    failure: (id: string) => hosts[0]?.failure(id),
    entries: (registry: string) => hosts[0]?.state.entries[registry]?.length ?? 0,
    /** Errors that reached the error boundary above the host. */
    escaped: () => [...escaped],
  }
}
const web: Platform = {
  platform: "web",
  openExternal: () => undefined,
  restart: async () => undefined,
  notify: async () => undefined,
}

/** A stand-in for the app interface the real host APIs attach to; each test overrides what it observes. */
function standIn(overrides: Partial<Interface>): Interface {
  return {
    sessions: () => [],
    current: () => undefined,
    tabs: {
      list: () => [],
      open() {},
      focus() {},
      move() {},
      close() {},
    },
    screen: () => undefined,
    scope: () => ServerScope.local,
    scoped: () => undefined,
    layout: {
      ready: () => true,
      open() {},
      close() {},
      toggle() {},
      hide() {},
      state: () => "closed",
      stored: () => [],
      side: {
        opened: () => true,
        toggle() {},
        menu: () => [],
        width: () => undefined,
        resize() {},
      },
      sidebar: {
        opened: () => false,
      },
      scroll: {
        get: () => undefined,
        set() {},
      },
    },
    settings() {},
    project() {},
    draft() {},
    command() {},
    run: () => false,
    commands: () => [],
    notify: async () => ({
      notification: false,
      sound: false,
    }),
    font: () => "fixture mono",
    mode: () => "dark",
    routing: () => false,
    path: () => "/",
    keybind: () => [],
    matches: () => false,
    servers: () => ["local"],
    server: () => undefined,
    ...overrides,
  }
}

/** The real host over the real HostApis of a web window; `mounted`, when given, attaches as the app interface. */
function RealHost(
  props: ParentProps<{
    definitions: readonly Entry[]
    captured: Captured
    mounted?: Interface
  }>,
) {
  const apis = createHostApis()
  props.captured.apis = apis
  const mounted = props.mounted
  useEffect(() => {
    if (!mounted) return
    return apis.attach(mounted)
  }, [mounted])
  return (
    <PluginHostProvider
      definitions={() => props.definitions}
      disabled={() => new Set<string>()}
      apis={apis.apis}
      whenMounted={apis.whenMounted}
    >
      {props.children}
    </PluginHostProvider>
  )
}

/**
 * Mounts the real host, the side region and the session screen's layout in a row `width` pixels wide, with every
 * panel's `main` tab stored. `select(key)` selects a tab as the user does; `drag(width)` drags the divider to that chat
 * panel width, once `handle()` shows the row is measured. The chat panel (`data-testid="chat"`) takes the width the
 * layout gives it. The conversation's own width
 * and the per-panel widths are in-memory stores, read back through `conversation()` and `widths()`.
 */
export function mountPanelWidths(input: { definitions: readonly Entry[]; active: string; width: number }) {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const captured: Captured = {}
  const active = externalValue(input.active)
  const conversation = createStore<{
    width: number
    resized: boolean
  }>({
    width: 600,
    resized: false,
  })
  const widths = createStore<Record<string, number>>({})
  const layouts: ReturnType<typeof useSessionScreenLayout>[] = []

  // SAFETY: the region passes the session through; the test's plugins read nothing of it.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const screen = {} as unknown as SessionScreen
  function Screen() {
    const current = useStoreValue(active.store)
    const stored = useStoreValue(widths)
    const sizes = useStoreValue(conversation)

    // SAFETY: the screen layout reads only `isDesktop`, `identity.params.id` and the view's side and session fields.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
    const session = {
      isDesktop: true,
      identity: {
        params: {
          id: "a",
        },
      },
      layout: {
        view: {
          side: {
            opened: () => true,
          },
          session: {
            width: sizes.width,
            resized: sizes.resized,
            resize: (width: number) => conversation.setState({ width, resized: true }),
          },
        },
      },
    } as unknown as SessionModel

    // SAFETY: the region reads only the session's key, location and visit; the test's plugins read none of them.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
    const view = {
      key: "fixture\na",
      id: "a",
      tab: "a",
      pending: false,
      location: {
        directory: "/repo",
      },
      visit: {},
    } as unknown as MountedSession

    const host = usePluginHost()
    const all = () => host.items(Panel).map((item) => `${item.plugin}:main`)
    const region = createRegion({
      region: "side",
      view,
      screen,
      tabs: {
        tabs: {
          all: all(),
          active: current.value,
        },
        all: all(),
        active: current.value,
        setAll() {},
        setActive: (key) => key && active.set(key),
        close() {},
        remap() {},
      },
      closed: createClosedTabs(),
      open() {},
      side: {
        opened: () => true,
        toggle() {},
      },
    })
    const layout = useSessionScreenLayout(session, {
      wide: region.wide,
      panel: region.pane("side").selected,
      widths: {
        get: (panel) => stored[panel],
        set: (panel, width) => widths.setState((previous) => ({ ...previous, [panel]: width })),
      },
    })
    layouts.push(layout)
    return (
      <div
        ref={(element) => layout.panel.ref(element ?? undefined)}
        style={{
          display: "flex",
          gap: "8px",
          width: `${input.width}px`,
        }}
      >
        <div
          data-testid="chat"
          style={{
            flexShrink: 0,
            width: layout.panel.width,
          }}
        />
        <div
          data-testid="side"
          style={{
            flex: 1,
          }}
        />
      </div>
    )
  }
  const dispose = render(
    <LanguageProvider locale="en">
      <PlatformProvider value={web}>
        <DialogProvider>
          <RealHost definitions={input.definitions} captured={captured}>
            <Screen />
          </RealHost>
        </DialogProvider>
      </PlatformProvider>
    </LanguageProvider>,
    container,
  )
  return {
    select: (key: string) => active.set(key),
    drag: (width: number) => layouts[0]?.panel.resize(width),
    /** The chat panel width the divider's handle starts a drag from, once the row is measured. */
    handle: () => layouts[0]?.panel.resizedWidth,
    chat: () => container.querySelector<HTMLElement>('[data-testid="chat"]')?.getBoundingClientRect().width,
    conversation: () => conversation.getState(),
    widths: () => widths.getState(),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host and HostApis, and the parts of the session screen that render plugin content for the routed
 * session: the side region (`createRegion`, `RegionContent`) with every panel's tabs stored, the
 * `session.panel.end` slot, whose input the screen builds this way, and the `session.location.menu` slot inside a
 * "Project menu" the way the session header's project menu holds it. `route(id)` routes a session the way the screen
 * does: a new session object each time, delivered through the same reactive inputs, while the one screen object
 * `ctx.screen` returns follows the route. Its composer records which session each attachment reached.
 */
export function mountSessionRegion(input: {
  definitions: readonly Entry[]
  active: string
  /** The routed session's messages, as its server holds them. */
  messages?: readonly SessionMessageInfo[]
}) {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const hosts: PluginHost[] = []
  const captured: Captured = {}
  const attached: string[] = []
  const object = (id: string) => {
    const value = {
      key: `fixture\n${id}`,
      id,
      tab: id,
      pending: false,
      location: {
        directory: "/repo",
      },
      visit: {},
      server: {
        data: {
          session: {
            message: {
              list: () => input.messages ?? [],
            },
          },
        },
      },
    }

    // SAFETY: the region and slot pass the object through; the test's plugins read only `key`, `id` and the
    // server's message list.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
    return value as unknown as MountedSession
  }
  const view = externalValue(object("a"))
  const routed = externalValue(true)
  const route = {
    composer: {
      attach: () => void attached.push(view.get().id),
      update() {},
      detach() {},
    },
  }

  // SAFETY: the test's plugin reads only `composer.attach` of the screen.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const screen = route as unknown as SessionScreen
  const sidebar = {
    opened: () => false,
    width: () => 0,
    transition: () => false,
    resize() {},
    toggle() {},
  }
  function Region() {
    const host = usePluginHost()
    hosts.push(host)
    const current = useStoreValue(view.store)
    // Every panel's `main` tab is stored, and `active` selected, as a strip restored after a reload.
    const all = () => host.items(Panel).map((item) => `${item.plugin}:main`)
    const region = createRegion({
      region: "side",
      view: current.value,
      screen,
      tabs: {
        tabs: {
          all: all(),
          active: input.active,
        },
        all: all(),
        active: input.active,
        setAll() {},
        setActive() {},
        close() {},
        remap() {},
      },
      closed: createClosedTabs(),
      open() {},
      side: {
        opened: () => true,
        toggle() {},
      },
    })
    if (!host.ready) return null
    return (
      <>
        <PluginSlot
          at="session.panel.end"
          input={{
            get session() {
              return current.value
            },
            screen,
          }}
        />
        <Menu modal={false}>
          {/* Without text, so the cases that read the region's text see only the plugins'. */}
          <Menu.Trigger
            aria-label="Project menu"
            style={{
              width: "16px",
              height: "16px",
            }}
          />
          {createPortal(
            <Menu.Content>
              <PluginSlot
                at="session.location.menu"
                input={{
                  get session() {
                    return current.value
                  },
                  screen,
                  shown: true,
                }}
              />
            </Menu.Content>,
            document.body,
          )}
        </Menu>
        <RegionContent
          pane={region.pane("side")}
          view={current.value}
          screen={screen}
          frame={{
            shown: () => true,
            present: () => true,
            placement: () => "side",
            reserve: () => false,
            animate: () => false,
            sidebar,
          }}
        />
      </>
    )
  }
  const dispose = render(
    <LanguageProvider locale="en">
      <PlatformProvider value={web}>
        <DialogProvider>
          <RealHost
            definitions={input.definitions}
            captured={captured}
            mounted={standIn({
              current: () => (routed.get() ? view.get() : undefined),
              screen: () => screen,
            })}
          >
            <Region />
          </RealHost>
        </DialogProvider>
      </PlatformProvider>
    </LanguageProvider>,
    container,
  )
  return {
    container,
    /** Routes a session: the screen creates a new session object for it. */
    route: (id: string) => view.set(object(id)),
    /** The route leaves while its old screen has not unmounted yet. */
    leave: () => routed.set(false),
    /** The session each composer attachment reached, in order. */
    attached,
    status: (id: string) => hosts[0]?.status(id),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host's theme contributions into the app's theme provider, as the window does. `options` reads the
 * theme picker's choices as Settings › Appearance lists them; `disable` and `enable` toggle a plugin as
 * Extensions › Plugins does. With `pending`, the plugin list has not arrived until `load()`. `applied` counts the
 * provider's `onThemeApplied` calls, which show a desktop window.
 */
export function mountThemes(input: { definitions: readonly Entry[]; pending?: true }) {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const disabled = externalValue<ReadonlySet<string>>(new Set())
  const loaded = externalValue(!input.pending)
  const hosts: PluginHost[] = []
  const themes: ReturnType<typeof useTheme>[] = []
  const applied = {
    count: 0,
  }
  function Capture() {
    hosts.push(usePluginHost())
    themes.push(useTheme())
    return null
  }
  // The theme context hands back a fresh value per render, so read the latest one rather than the first.
  const theme = () => themes[themes.length - 1]
  function Fixture() {
    const off = useStoreValue(disabled.store)
    const ready = useStoreValue(loaded.store)
    return (
      <ThemeProvider onThemeApplied={() => void applied.count++}>
        <LanguageProvider locale="en">
          <DialogProvider>
            <PluginHostProvider
              definitions={() => input.definitions}
              disabled={() => off.value}
              apis={fakeApis(unused)}
              whenMounted={mounted}
            >
              <PluginThemes loaded={() => ready.value} />
              <Capture />
            </PluginHostProvider>
          </DialogProvider>
        </LanguageProvider>
      </ThemeProvider>
    )
  }
  const dispose = render(<Fixture />, container)
  return {
    status: (id: string) => hosts[0]?.status(id),
    options: () =>
      theme()?.ids.map((id) => ({
        id,
        name: theme()?.name(id),
      })) ?? [],
    select: (id: string) => theme()?.setTheme(id),
    selected: () => theme()?.themeId(),
    applied: () => applied.count,
    load: () => loaded.set(true),
    disable: (id: string) => disabled.set(new Set([id])),
    enable: () => disabled.set(new Set<string>()),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host and the composer lane's plugin pills for one session, as the composer region renders them
 * (right-aligned). The session's directory is `/repo`.
 */
export function mountComposerPills(input: { definitions: readonly Entry[] }) {
  const container = document.createElement("div")
  container.dataset.testid = "composer-pills"
  container.style.position = "relative"
  container.style.marginTop = "240px"
  document.body.appendChild(container)
  const hosts: PluginHost[] = []
  const captured: Captured = {}
  const value = {
    key: "fixture\na",
    id: "a",
    directory: "/repo",
    visit: {},
  }

  // SAFETY: the pill renderer passes the session through; the test's plugins read only `directory`.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const session = value as unknown as MountedSession

  // SAFETY: as above; the test's plugins never read the screen.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const screen = {} as unknown as SessionScreen
  function Pills() {
    const host = usePluginHost()
    hosts.push(host)
    if (!host.ready) return null
    return <SessionPluginPills session={session} screen={screen} alignment="end" />
  }
  const dispose = render(
    <LanguageProvider locale="en">
      <PlatformProvider value={web}>
        <DialogProvider>
          <RealHost definitions={input.definitions} captured={captured}>
            <Pills />
          </RealHost>
        </DialogProvider>
      </PlatformProvider>
    </LanguageProvider>,
    container,
  )
  return {
    status: (id: string) => hosts[0]?.status(id),
    failure: (id: string) => hosts[0]?.failure(id),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host and one message's production Markdown inside the session screen's `PluginLinks`, for a session
 * whose directory is `/repo`. `show(text, streaming)` replaces the message as a stream does; `define` replaces the
 * plugins, as plugin GUIs join and leave.
 */
export function mountCodeBlocks(input: { definitions: readonly Entry[] }) {
  const container = document.createElement("div")
  container.dataset.testid = "code-blocks"
  document.body.appendChild(container)
  const hosts: PluginHost[] = []
  const captured: Captured = {}
  const definitions = externalValue<readonly Entry[]>(input.definitions)
  const message = createStore({
    text: "",
    streaming: false,
  })
  const value = {
    key: "fixture\na",
    id: "a",
    tab: "a",
    pending: false,
    directory: "/repo",
    visit: {},
  }

  // SAFETY: PluginLinks passes the session through; the test's plugins read only `directory`.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const session = value as unknown as MountedSession
  function Message() {
    const host = usePluginHost()
    hosts.push(host)
    const current = useStoreValue(message)
    if (!host.ready) return null
    return (
      <PluginLinks session={session}>
        <Markdown text={current.text} streaming={current.streaming} />
      </PluginLinks>
    )
  }
  function Host() {
    const apis = createHostApis()
    captured.apis = apis
    const current = useStoreValue(definitions.store)
    return (
      <PluginHostProvider
        definitions={() => current.value}
        disabled={() => new Set<string>()}
        apis={apis.apis}
        whenMounted={apis.whenMounted}
      >
        <Message />
      </PluginHostProvider>
    )
  }
  const dispose = render(
    <LanguageProvider locale="en">
      <PlatformProvider value={web}>
        <DialogProvider>
          <Host />
        </DialogProvider>
      </PlatformProvider>
    </LanguageProvider>,
    container,
  )
  return {
    show: (text: string, streaming = false) =>
      message.setState({
        text,
        streaming,
      }),
    define: (next: readonly Entry[]) => definitions.set(next),
    status: (id: string) => hosts[0]?.status(id),
    failure: (id: string) => hosts[0]?.failure(id),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}

/**
 * Mounts the real host over the real HostApis of a web window, before the app interface mounts, with the window's
 * toast region. `attach()` mounts a stand-in for the interface: its layout records each write and reports a tab it
 * opened as visible, its server is the local one, and its mono font is "fixture mono".
 */
export function mountHostApis(input: { definitions: readonly Entry[] }) {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const writes: string[] = []
  const opened: string[] = []
  const hosts: PluginHost[] = []
  const captured: Captured = {}
  const layout = standIn({}).layout
  const mounted = standIn({
    layout: {
      ...layout,
      open(key) {
        writes.push(`open ${key}`)
        opened.push(key)
      },
      close: (key) => void writes.push(`close ${key}`),
      toggle: (key) => void writes.push(`toggle ${key}`),
      state: (key) => (opened.includes(key) ? "visible" : "closed"),
      scroll: {
        get: () => undefined,
        set: (_session, key) => void writes.push(`scroll ${key}`),
      },
    },
    settings: (page) => void writes.push(`settings ${page}`),
  })
  function Capture() {
    hosts.push(usePluginHost())
    return null
  }
  const dispose = render(
    <LanguageProvider locale="en">
      <PlatformProvider value={web}>
        <DialogProvider>
          <RealHost definitions={input.definitions} captured={captured}>
            <Capture />
          </RealHost>
          <Toast.Region />
        </DialogProvider>
      </PlatformProvider>
    </LanguageProvider>,
    container,
  )
  return {
    /** Layout writes the interface received, in order. */
    writes,
    /** Mounts the interface. */
    attach: () => void captured.apis?.attach(mounted),
    reload: (id: string) => hosts[0]?.reload(id),
    status: (id: string) => hosts[0]?.status(id),
    unmount: () => {
      dispose()
      container.remove()
    },
  }
}
