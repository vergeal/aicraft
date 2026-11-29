/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { useMemo } from "react"
import { Component } from "@aicraft/ui/react"
import { ServerRowMenu } from "@/servers/registry/row-menu"
import { ServerHealthIndicator } from "@/servers/registry/row"
import { PluginServerRow } from "@/servers/registry/plugin-row"
import { AddServerMenu } from "@/servers/registry/add-menu"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection } from "@/runtime/server/registry"
import { isServerFailed, isServerUnauthorized } from "@/runtime/server/health-machine"
import { useServerCollectionController } from "@/servers/registry/controller"
import { DialogServer } from "@/servers/connect/dialog"
import { SettingsList } from "@/settings/list"
import { ShellSetting } from "@/settings/general/general"
import { createServerShellController } from "@/settings/general/controllers"
import type { SettingsServer } from "./inventory"
import { SettingsPageHeader } from "@/settings/page-header"
/** The only server's connection and preferences. */
export const SettingsServerGeneral: Component<{
  entry: SettingsServer
  onAddServer: () => void
}> = (props) => {
  const language = useLanguage()
  const controller = useServerCollectionController()
  const health = useMemo(() => controller.collection.health()[props.entry.key], [])
  return (
    <>
      <SettingsServersHeader title={language.t("settings.section.server")} onAddServer={props.onAddServer} />

      <div className="settings-tab-body settings-tab-body--sectioned">
        <section
          className="settings-section settings-server-connection"
          data-component="settings-server-connection"
          aria-labelledby="settings-server-connection-title"
        >
          <h3 id="settings-server-connection-title" className="settings-section-title">
            {language.t("settings.server.section.connection")}
          </h3>
          <SettingsList>
            <ServerConnectionRow entry={props.entry} />
          </SettingsList>
        </section>

        {(props.entry.connection && !isServerFailed(health) ? props.entry.connection : undefined) && (
          <section className="settings-section" aria-labelledby="settings-server-preferences-title">
            <h3 id="settings-server-preferences-title" className="settings-section-title">
              {language.t("settings.tab.preferences")}
            </h3>
            <SettingsList>
              <ServerShell
                server={props.entry.connection && !isServerFailed(health) ? props.entry.connection : undefined}
              />
            </SettingsList>
          </section>
        )}
      </div>
    </>
  )
}

/** Every server, each with its connection and terminal shell. */
export const SettingsServerList: Component<{
  servers: readonly SettingsServer[]
  /** The server whose shell row search results reveal. */
  selected?: string
  onAddServer: () => void
  onServerChange: (server: ServerConnection.Any) => void
}> = (props) => {
  const language = useLanguage()
  const controller = useServerCollectionController()
  return (
    <>
      <SettingsServersHeader title={language.t("settings.tab.servers")} onAddServer={props.onAddServer} />

      <div className="settings-tab-body settings-tab-body--sectioned">
        {props.servers.map((entry) => (
          <section
            className="settings-section settings-server-connection"
            data-component="settings-server-connection"
            data-current={entry.key === props.selected ? "" : undefined}
            aria-labelledby={`settings-server-${entry.key}`}
          >
            <h3 id={`settings-server-${entry.key}`} className="settings-section-title" dir="auto" title={entry.name}>
              {entry.name}
            </h3>
            <SettingsList>
              <ServerConnectionRow
                entry={entry}
                current={entry.key === props.selected}
                showName={false}
                onServerChange={props.onServerChange}
              />
              {(entry.connection && !isServerFailed(controller.collection.health()[entry.key])
                ? entry.connection
                : undefined) && (
                <ServerShell
                  server={
                    entry.connection && !isServerFailed(controller.collection.health()[entry.key])
                      ? entry.connection
                      : undefined
                  }
                  action={entry.key === props.selected ? undefined : `settings-shell:${entry.key}`}
                />
              )}
            </SettingsList>
          </section>
        ))}
      </div>
    </>
  )
}
function SettingsServersHeader(props: { title: string; onAddServer: () => void }) {
  const language = useLanguage()
  return (
    <SettingsPageHeader
      title={props.title}
      description={language.t("settings.servers.description")}
      actions={<AddServerMenu onAddServer={props.onAddServer} />}
    />
  )
}
function ServerConnectionRow(props: {
  entry: SettingsServer
  current?: boolean
  /** The list card names the server in its own heading, so the row only repeats it for a single server. */
  showName?: boolean
  onServerChange?: (server: ServerConnection.Any) => void
}) {
  const dialog = useDialog()
  const language = useLanguage()
  const controller = useServerCollectionController()
  const health = useMemo(() => controller.collection.health()[props.entry.key], [])
  const edit = (server: ServerConnection.Http) =>
    void dialog.push(() => <DialogServer mode="edit" server={server} onSave={props.onServerChange} />)

  // An HTTP server that rejects its saved credentials signs in again through the edit dialog.
  const signedOut = (server: ServerConnection.Any) =>
    server.type === "http" && isServerUnauthorized(health) ? server : undefined
  return (props.entry.source?.entry.row ? props.entry.key : undefined) ? (
    <PluginServerRow server={props.entry.source?.entry.row ? props.entry.key : undefined} controller={controller} />
  ) : (
    props.entry.connection && (
      <div className="settings-servers-row">
        <div className="settings-servers-lead">
          <ServerHealthIndicator health={health} />
          <div className="settings-servers-copy">
            {(props.showName !== false || props.current) && (
              <div className="settings-servers-name-line">
                {props.showName !== false && (
                  <bdi className="settings-servers-name" dir="auto" title={props.entry.name}>
                    {props.entry.name}
                  </bdi>
                )}
                {props.current && (
                  <span className="settings-servers-current">{language.t("settings.servers.current")}</span>
                )}
              </div>
            )}
            {ServerConnection.http(props.entry.connection)?.url && (
              <bdi
                className="settings-servers-meta"
                dir="ltr"
                title={ServerConnection.http(props.entry.connection)?.url}
              >
                {ServerConnection.http(props.entry.connection)?.url}
              </bdi>
            )}
          </div>
        </div>
        <div className="settings-servers-actions">
          {signedOut(props.entry.connection) && (
            <Button size="small" variant="neutral" onClick={() => edit(signedOut(props.entry.connection))}>
              {language.t("server.action.authenticate")}
            </Button>
          )}
          <ServerRowMenu server={props.entry.connection} domain={controller} onEdit={edit} />
        </div>
      </div>
    )
  )
}
function ServerShell(props: { server: ServerConnection.Any; action?: string }) {
  const controller = createServerShellController(() => props.server)
  return <ShellSetting controller={controller} action={props.action} />
}
