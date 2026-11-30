/** @jsxImportSource react */
import { Suspense, createContext, lazy, useContext, useEffect, useMemo, useState } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { runsOn, type Bridge } from "@aicraft/aix/gui/host"
import { builtins } from "./builtins"
import { PluginGuiLoader, type PluginGui } from "./plugins"
import { createMenubarItems, MenubarItemsProvider } from "./menubar-items"
import { usePlatform } from "@/runtime/platform/platform"
import { PluginHostProvider, usePluginHost } from "./host"
import { createIpcClients } from "./ipc"
import { createPluginAttachment, createHostApis, PluginAttachmentProvider, type HostApis } from "./host-apis"
import { PluginCommands } from "./commands"
import { PluginStyles, PluginThemes } from "./render"
import { PluginServersProvider } from "./servers"
import { PluginServerEndpoints } from "./server-shell"
const HostApisContext = createContext<HostApis | undefined>(undefined)

// Desktop only: a window loads the plugin GUIs main sends.
const PluginsContext = createContext<
  | {
      bridge: Bridge
      set: (plugins: readonly PluginGui[], reserved: readonly string[]) => void
      reserved: readonly string[]
    }
  | undefined
>(undefined)
const PluginHotReload = import.meta.env.DEV ? lazy(() => import("./hmr")) : undefined

/** The ids of plugins on the app's own server whose GUI cannot load because a built-in plugin claims the id. */
export function useReservedPlugins() {
  const plugins = useContext(PluginsContext)
  return () => plugins?.reserved ?? []
}
export function useHostApis() {
  const value = useContext(HostApisContext)
  if (!value) throw new Error("Host APIs are unavailable")
  return value
}

/** Mounts the plugin host for the window. Lives above the app interface so plugins can contribute servers. */
export function PluginRoot(props: ParentProps) {
  const platform = usePlatform()
  // The Ipc clients own timers, a machine and a bridge listener; they are created once per mount and disposed on
  // unmount. The other two run every render because they read hooks, and each keeps its own persistent resources (a
  // store, the menubar listener) in a ref. Solid ran this body once; React runs it per render.
  const [ipcs] = useState(() => createIpcClients(platform.plugins))
  const apis = createHostApis()
  const menubar = createMenubarItems(platform.plugins)
  const bridge = platform.plugins
  useEffect(() => {
    return () => ipcs.dispose()
  }, [])
  const os = platform.platform === "desktop" ? platform.os : undefined
  const localBuiltins = useMemo(() => builtins.filter((definition) => runsOn(definition, os)), [os])

  // The GUIs of the plugins on the app's own server, as main sends them; undefined until main first sends them. The web
  // runs built-ins only.
  const [plugins, setPlugins] = useState<readonly PluginGui[] | undefined>(bridge ? undefined : [])
  // Plugins whose GUI cannot load because a built-in claims the id, as main reports them; Extensions › Plugins shows
  // them.
  const [reserved, setReserved] = useState<readonly string[]>([])

  // The same definitions in the same order are no change, so a refetch that found nothing new restarts nothing.
  const definitions = useMemo(
    () => [...localBuiltins, ...(plugins ?? []).map((plugin) => plugin.definition)],
    [localBuiltins, plugins],
  )
  const builtinIds = useMemo(() => new Set(builtins.map((builtin) => builtin.id)), [])
  // The loader hands over a freshly mapped array on every pass, so the setter compares instead of trusting identity:
  // an equal list must not write state, or the write re-runs the loader and React reports an update loop.
  const publish = useMemo(
    () => (next: readonly PluginGui[], ids: readonly string[]) => {
      setPlugins((previous) => sameGuis(previous, next) ? previous : next)
      setReserved((previous) => (sameIds(previous, ids) ? previous : ids))
    },
    [],
  )
  const pluginsContext = useMemo(
    () => (bridge ? { bridge, set: publish, reserved } : undefined),
    [bridge, publish, reserved],
  )
  return (
    <HostApisContext.Provider value={apis}>
      <PluginsContext.Provider value={pluginsContext}>
        <PluginHostProvider
          definitions={() => definitions}
          bridge={bridge}
          builtins={builtinIds}
          servers
          apis={apis.apis}
          whenMounted={apis.whenMounted}
          ipc={bridge ? (token) => ipcs.client(token) : undefined}
          plugin={(id) => plugins?.find((plugin) => plugin.definition.id === id)}
          generation={ipcs.generation}
          ipcFailed={ipcs.failed}
        >
          <PluginStyles />
          <PluginThemes loaded={() => plugins !== undefined} />
          {PluginHotReload && (
            <Suspense>
              <PluginHotReload />
            </Suspense>
          )}
          <MenubarItemsProvider value={menubar}>
            <PluginServersProvider>{props.children}</PluginServersProvider>
          </MenubarItemsProvider>
        </PluginHostProvider>
      </PluginsContext.Provider>
    </HostApisContext.Provider>
  )
}

/** Attaches the session and layout HostApis and publishes plugin commands. Renders once plugins are active. */
export function PluginAttachment(props: ParentProps) {
  const host = usePluginHost()
  const attachment = createPluginAttachment(useHostApis())
  const plugins = useContext(PluginsContext)
  return (
    <PluginAttachmentProvider value={attachment}>
      <PluginCommands />
      <PluginServerEndpoints />
      {plugins && <PluginGuiLoader bridge={plugins.bridge} onChange={plugins.set} />}
      {host.ready && (
        <>
          <MountedInterface attach={attachment.attach} />
          {props.children}
        </>
      )}
    </PluginAttachmentProvider>
  )
}

/**
 * The app interface as the HostApis see it, mounted as the routes first render and not before: writes and dialogs made
 * while plugins set up wait until then.
 */
function MountedInterface(props: { attach: () => () => void }) {
  useEffect(() => {
    return props.attach()
  }, [])
  return null
}

/** Two loader passes carry the same plugins when each id keeps its definition and options objects. */
function sameGuis(previous: readonly PluginGui[] | undefined, next: readonly PluginGui[]) {
  if (previous === undefined || previous.length !== next.length) return false
  // `client` is deliberately ignored: the loader builds it fresh on every pass, and the host reads it lazily.
  return previous.every(
    (gui, index) => gui.definition === next[index].definition && gui.options === next[index].options,
  )
}

function sameIds(previous: readonly string[], next: readonly string[]) {
  return previous.length === next.length && previous.every((id, index) => id === next[index])
}
