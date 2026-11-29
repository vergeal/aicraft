/** @jsxImportSource react */
import type { PluginInfo } from "@aicraft/client"
import { Predicate } from "effect"
import { useId, useMemo, useState } from "react"
import { Badge } from "@aicraft/ui/badge"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { Switch } from "@aicraft/ui/switch"
import { TruncatedText } from "@aicraft/ui/truncated-text"
import { pluginLabel } from "@/providers/catalog/plugin"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { SettingsList } from "@/settings/list"
import { showToast } from "@/shell/notifications/toast"
import { builtins } from "./builtins"
import { usePluginHost } from "./host"
import { useReservedPlugins } from "./root"

/**
 * The plugins a server lists, for the Plugins tab of Extensions. Only the desktop app's own server (`own`) runs its
 * plugins' GUIs in this window, so only its rows add the window's controls; other servers and the web list names.
 */
export function ExtensionPlugins(props: {
  plugins: readonly PluginInfo[]
  own: boolean
  showSource?: boolean
  selected?: string
  onSelect?: (id: string) => void
}) {
  const language = useLanguage()
  const listed = props.plugins.filter((plugin) => plugin.source.type !== "builtin")
  // The server reports plugins in discovery order; this list reads as an index too, so sort by the visible name.
  const sorted = listed.toSorted((a, b) => pluginLabel(a).localeCompare(pluginLabel(b)))
  return (
    <>
      {props.own ? (
        <OwnServerPlugins
          plugins={listed}
          showSource={props.showSource}
          selected={props.selected}
          onSelect={props.onSelect}
        />
      ) : (
        <SettingsList variant="catalog">
          <>
          {sorted.map((plugin) => {
            const name = pluginLabel(plugin)
            const id = plugin.id ?? name
            const lead = (
              <div className="settings-extension-lead">
                <Icon name="cube" className="text-v2-icon-icon-muted shrink-0" />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="settings-provider-main">
                    <TruncatedText text={name} className="settings-extension-name" />
                    {props.showSource && <PluginSource source={plugin.source.type} />}
                  </div>
                  {/* A name that already reads as its id does not repeat it underneath. */}
                  {(plugin.id && plugin.id !== name ? plugin.id : undefined) && (
                    <div className="settings-provider-main settings-extension-note">
                      <bdi dir="ltr" className="min-w-0">
                        <TruncatedText text={plugin.id && plugin.id !== name ? plugin.id : ""} />
                      </bdi>
                    </div>
                  )}
                </div>
              </div>
            )
            return props.onSelect ? (
              <button
                type="button"
                className="settings-extension-row explore-plugin-row"
                data-selected={props.selected === id ? "" : undefined}
                onClick={() => props.onSelect?.(id)}
              >
                {lead}
              </button>
            ) : (
              <div className="settings-extension-row">{lead}</div>
            )
          })}
          </>
        </SettingsList>
      )}
      {/* Built-ins always run and stay out of the rows, so the list says where they went instead. */}
      {builtins.length > 0 && <p className="settings-extension-note">{language.t("settings.plugins.builtin.note")}</p>}
    </>
  )
}
const sourceLabels = {
  builtin: "explore.plugins.source.builtin",
  package: "explore.plugins.source.package",
  local: "explore.plugins.source.local",
  sdk: "explore.plugins.source.sdk",
} as const
export function PluginSource(props: { source: PluginInfo["source"]["type"] }) {
  const language = useLanguage()
  return <Badge>{language.t(sourceLabels[props.source])}</Badge>
}

/**
 * The plugins of the desktop app's own server, merged by id with what main and this window know of their GUIs: a
 * switch that turns off only the desktop UI, Reload, status and errors, and rows for plugins main lists that the
 * server list does not name. Built-ins always run and stay hidden unless they failed, which only this list reports.
 */
function OwnServerPlugins(props: {
  plugins: readonly PluginInfo[]
  showSource?: boolean
  selected?: string
  onSelect?: (id: string) => void
}) {
  const language = useLanguage()
  const host = usePluginHost()
  const bridge = usePlatform().plugins
  const reserved = useReservedPlugins()
  const builtin = (id: string) => builtins.some((definition) => definition.id === id)

  // A server plugin's id can be a built-in's (a reserved id), so each row looks up its own kind of item.
  const itemOf = (id: string, kind: "builtin" | "config") =>
    host.installed.find((item) => item.id === id && item.builtin === (kind === "builtin"))
  const defined = (id: string) => !builtin(id) && host.definitions().some((definition) => definition.id === id)

  // What the window knows of a plugin on this server. A plugin without a GUI has nothing besides its name.
  const kind = (id: string | undefined) => {
    if (!id) return undefined
    if (reserved().includes(id)) return "reserved"
    const item = itemOf(id, "config")
    if (item?.unsupported) return "unsupported"

    // A bundle main could not read never reaches the window.
    if (item?.error !== undefined && !defined(id)) return "unreadable"
    if (item || defined(id)) return "loaded"
    return undefined
  }

  // Plugins main reports that the server list does not name, for example while that list loads or after it failed.
  const unnamed = useMemo(() => {
    const named = new Set(props.plugins.flatMap((plugin) => (plugin.id ? [plugin.id] : [])))
    return [
      ...new Set([
        ...host.definitions().flatMap((definition) => (builtin(definition.id) ? [] : [definition.id])),
        ...host.installed.flatMap((item) => (item.builtin ? [] : [item.id])),
        ...reserved(),
      ]),
    ].filter((id) => !named.has(id))
  }, [])

  // Why the window entry or main's entry failed; either fails the plugin.
  const errorOf = (id: string, kind: "builtin" | "config") => host.failure(id)?.error ?? itemOf(id, kind)?.error

  // The server reports plugins in discovery order; the page reads as an index, so sort by the name a user sees.
  const listed = useMemo(() => props.plugins.toSorted((a, b) => pluginLabel(a).localeCompare(pluginLabel(b))), [])
  const failedBuiltins = useMemo(
    () =>
      host
        .definitions()
        .flatMap((definition) =>
          builtin(definition.id) && errorOf(definition.id, "builtin") !== undefined ? [definition.id] : [],
        ),
    [],
  )

  // The switch already shows whether a plugin runs; only the states it cannot show get a label.
  const status = (id: string, kind: "builtin" | "config") => {
    const value = host.status(id) ?? "loading"
    if (value === "failed" || (value === "active" && itemOf(id, kind)?.error))
      return language.t("settings.plugins.status.failed")
    if (value === "active" || value === "disabled") return undefined
    return language.t("settings.plugins.status.loading")
  }
  const reason = (cause: unknown) =>
    Predicate.hasProperty(cause, "code") && cause.code === "notFound"
      ? language.t("settings.plugins.error.notFound")
      : language.t("common.requestFailed")
  const run = (work: Promise<void> | undefined) =>
    (work ?? Promise.resolve()).catch((cause: unknown) =>
      showToast({
        variant: "error",
        title: reason(cause),
      }),
    )
  const row = (input: {
    id: string | undefined
    name: string
    /** A machine id shown under the name when the name alone cannot identify the row. */
    secondary?: string
    builtin?: boolean
    source?: PluginInfo["source"]["type"]
  }) => {
    const state = () => (input.builtin ? "loaded" : kind(input.id))
    const part = input.builtin ? "builtin" : "config"
    const live = () => (state() === "loaded" ? input.id : undefined)
    /** What this row's switch leaves running besides the desktop UI. */
    const parts = () => {
      const item = input.id ? itemOf(input.id, part) : undefined
      return {
        server: item?.server,
        tui: item?.tui,
      }
    }
    // Reload follows the id: a row main could not read still needs its retry.
    const actionable = () => (input.id && (state() === "loaded" || state() === "unreadable") ? input.id : undefined)
    // The switch is controlled by the stored value, so a failed request rolls back on its own; these only keep a
    // second click from racing the first and put the reason on the row instead of only in a toast.
    const [saving, setSaving] = useState(false)
    const [failure, setFailure] = useState<string | undefined>(undefined)
    // Reload is its own busy state, separate from a toggle's: only the Reload button reports it, and the switch
    // beside it stays flippable. The id says which row is reloading, so a second click cannot start a second reload.
    const [reloading, setReloading] = useState<string | undefined>(undefined)
    const toggle = (id: string, next: boolean) => {
      if (saving) return
      setSaving(true)
      setFailure(undefined)
      const work = next ? bridge?.manager.enable(id) : bridge?.manager.disable(id)
      void (work ?? Promise.resolve())
        .catch((cause: unknown) => setFailure(reason(cause)))
        .finally(() => setSaving(false))
    }

    // Main entries reload through the manager; the renderer entry reloads here.
    const reload = (id: string) => {
      if (reloading !== undefined) return
      setReloading(id)
      host.reload(id)
      void run(bridge?.manager.reload(id)).finally(() => setReloading(undefined))
    }
    const leadContent = (
      <>
        <Icon name="cube" className="text-v2-icon-icon-muted shrink-0" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="settings-provider-main">
            <bdi dir="auto" className="settings-extension-name truncate">
              {input.name}
            </bdi>
            {input.builtin && <Badge>{language.t("settings.plugins.builtin")}</Badge>}
            {!input.builtin && props.showSource && input.source && (
              <PluginSource source={!input.builtin && props.showSource && input.source} />
            )}
          </div>
          {(input.secondary || parts().server || parts().tui) && (
            <div className="settings-provider-main settings-extension-note">
              {input.secondary && (
                <bdi dir="ltr" className="min-w-0">
                  <TruncatedText text={input.secondary} />
                </bdi>
              )}
              {/* Quiet text instead of two more badges, so a row keeps one main badge at most. */}
              {parts().server && <span>{language.t("settings.plugins.part.server")}</span>}
              {parts().tui && <span>{language.t("settings.plugins.part.tui")}</span>}
            </div>
          )}
          {(() => {
            const id = live()
            const error = id ? errorOf(id, part) : undefined
            return error ? <PluginError error={error} /> : null
          })()}
          {state() === "unsupported" && (
            <span className="settings-extension-note" data-tone="danger">
              {language.t("settings.plugins.unsupported")}
            </span>
          )}
          {(() => {
            const id = state() === "unreadable" ? input.id : undefined
            const error = id ? itemOf(id, part)?.error : undefined
            return error ? <PluginError error={error} /> : null
          })()}
          {state() === "reserved" && (
            <span className="settings-extension-note" data-tone="danger">
              {language.t("settings.plugins.reserved")}
            </span>
          )}
          {failure && (
            <span className="settings-extension-note" data-tone="danger" role="alert">
              {failure}
            </span>
          )}
        </div>
      </>
    )
    return (
      <div className="settings-extension-row">
        {input.id && props.onSelect ? (
          <button
            type="button"
            className="settings-extension-lead explore-plugin-select"
            data-selected={props.selected === input.id ? "" : undefined}
            onClick={() => input.id && props.onSelect?.(input.id)}
          >
            {leadContent}
          </button>
        ) : (
          <div className="settings-extension-lead">{leadContent}</div>
        )}
        {actionable() && (
          <div className="settings-servers-actions" aria-busy={saving || reloading ? "true" : undefined}>
            {/* The state label lives in the trailing slot, so showing it never changes the row's height. */}
            {(() => {
              const id = state() === "loaded" ? actionable() : undefined
              const label = id ? status(id, part) : undefined
              return label ? <span className="settings-extension-note">{label}</span> : null
            })()}
            <Button
              size="small"
              variant="ghost"
              disabled={saving || reloading !== undefined}
              onClick={() => {
                const id = actionable()
                if (id) reload(id)
              }}
            >
              {language.t("settings.plugins.reload")}
            </Button>
            {/* A built-in always runs; it keeps the switch's width, so every Reload lines up. */}
            {!input.builtin && state() === "loaded" ? (
              <>
                {/* Kept mounted while a toggle saves: replacing it with a spinner unmounted the control and dropped
                                                              focus out of the row. The pending state is the native `disabled` (Kobalte forwards it to the input
                                                              and switch.css paints `[data-disabled]`), so the node and the row's layout stay put; the brief
                                                              blur of the focused switch is a known trade-off of this state, not a missed fix. The actions
                                                              wrapper above also carries `aria-busy`, and Reload is disabled for the same span. */}
                {(() => {
                  const id = actionable()
                  return (
                    <Switch
                      hideLabel
                      checked={id ? (itemOf(id, part)?.enabled ?? true) : true}
                      disabled={saving || !id}
                      onChange={(next) => {
                        if (id) toggle(id, next)
                      }}
                    >
                      {id ?? ""}
                    </Switch>
                  )
                })()}
              </>
            ) : (
              <span className="w-6 shrink-0" aria-hidden="true" />
            )}
          </div>
        )}
      </div>
    )
  }
  return (
    <>
      <SettingsList variant="catalog">
        <>
        {listed.map((plugin) => {
          const name = pluginLabel(plugin)
          return row({
            id: plugin.id,
            name,
            // A row that already reads as its id does not repeat it underneath.
            secondary: name === plugin.id ? undefined : plugin.id,
            source: plugin.source.type,
          })
        })}
        {unnamed.map((id) =>
          row({
            id,
            name: language.t("settings.plugins.unknown"),
            secondary: id,
          }),
        )}
        {failedBuiltins.map((id) =>
          row({
            id,
            name: id,
            builtin: true,
            source: "builtin",
          }),
        )}
        </>
      </SettingsList>
      {host.installed.some((item) => !item.builtin) && (
        <p className="settings-extension-note">{language.t("settings.plugins.parts.note")}</p>
      )}
    </>
  )
}

/** A plugin's error: its first line, the message, with the rest (such as a stack trace) behind a toggle. */
function PluginError(props: { error: string }) {
  const language = useLanguage()
  const id = useId()
  const [open, setOpen] = useState(false)
  const message = props.error.split("\n", 1)[0]
  const more = props.error.trimEnd().includes("\n")
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <pre id={id} className="settings-server-dialog-error font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">
        {open || !more ? props.error : message}
      </pre>
      {more && (
        <Button
          size="small"
          variant="ghost-muted"
          className="settings-plugin-error-toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
        >
          {language.t(open ? "settings.plugins.error.hide" : "settings.plugins.error.show")}
        </Button>
      )}
    </div>
  )
}
