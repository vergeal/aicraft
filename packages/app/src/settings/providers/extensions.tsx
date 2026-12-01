/** @jsxImportSource react */
import { Predicate } from "effect"
import { useEffect, ReactNode } from "react"
import { Component } from "@aicraft/ui/react"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Button } from "@aicraft/ui/button"
import { Switch } from "@aicraft/ui/switch"
import { useQuery } from "@tanstack/react-query"
import { Tabs } from "@aicraft/ui/tabs"
import { Loader } from "@aicraft/ui/loader"
import { TruncatedText } from "@aicraft/ui/truncated-text"
import { useLanguage } from "@/runtime/i18n/language"
import { useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { useMcpToggle } from "@/providers/connect/mcp"
import { DialogMcp } from "@/providers/connect/mcp-dialog"
import { SettingsList } from "@/settings/list"
import { configuredLanguageServers } from "@/settings/workspaces/project-lsp"
import type { SettingsView } from "@/settings/surface"
import { SettingsPageHeader } from "@/settings/page-header"
import "@/settings/settings.css"
import "@/shell/search-list.css"

const statusLabels = {
  connected: "mcp.status.connected",
  failed: "mcp.status.failed",
  needs_auth: "mcp.status.needs_auth",
  disabled: "mcp.status.disabled",
} as const

function SectionHeading(props: { description: string }) {
  const language = useLanguage()

  return (
    <div className="flex items-center justify-between">
      <span className="settings-extension-heading">{props.description}</span>
      <span className="settings-extension-note">{language.t("settings.extensions.manageConfig")}</span>
    </div>
  )
}

export const SettingsExtensions: Component<{
  directory?: string
  subtab?: SettingsView["subtab"]
  onSubtab: (value: SettingsView["subtab"]) => void
  headerAction?: ReactNode
}> = (props) => {
  const language = useLanguage()
  const serverSdk = useServerSDK()
  const data = useData()
  const dialog = useDialog()

  // MCP connections are per Location, so read and toggle them where the active session runs, as the TUI does. The
  // names come from the default Location so this page lists only the servers available to all projects.
  const location = () =>
    props.directory
      ? {
          directory: props.directory,
        }
      : data.location.default()

  const toggleMcp = useMcpToggle(() => props.directory)

  // The synced lists follow mcp.status.changed, so a finished sign-in shows up without a refetch.
  useEffect(() => {
    if (serverSdk.connection.status() !== "connected") return
    void data.location.mcp.server.sync(data.location.default()).catch(() => undefined)

    if (props.directory) void data.location.mcp.server.sync(location()).catch(() => undefined)
  }, [])

  // Read during render: the query settles after mount, so a memo kept the empty answer and the tab listed no MCP
  // server at all.
  const mcps = (() => {
    const active = data.location.mcp.server.list(location())

    return (data.location.mcp.server.list(data.location.default()) ?? [])
      .map((server) => active?.find((item) => item.name === server.name) ?? server)
      .toSorted((a, b) => a.name.localeCompare(b.name))
  })()

  const toggle = (name: string) => {
    if (toggleMcp.isPending) return
    toggleMcp.mutate(name)
  }

  // Language servers come from the same document the MCP note points at, and they are read-only here: enabling or
  // disabling one belongs to aicraft.json, so this tab reports what is configured instead of editing it.
  const connected = serverSdk.connection.status() === "connected"

  const languageServers = useQuery({
    queryKey: [serverSdk.scope, "settings-extensions-language-servers"],
    enabled: connected,
    queryFn: () =>
      serverSdk.api.config.get({
        location: undefined,
      }),
  })

  // Read during render: the config query settles after mount, so a memo kept the empty answer.
  const configuredLanguageServersState = configuredLanguageServers(
    languageServers.isPending || languageServers.isError ? [] : (languageServers.data ?? []),
  )

  useEffect(() => {
    return serverSdk.event.on("config.updated", () => void languageServers.refetch())
  }, [])

  return (
    <>
      <SettingsPageHeader
        title={language.t("settings.tab.extensions")}
        description={language.t("settings.extensions.description")}
        actions={props.headerAction}
      />

      <div className="settings-tab-body">
        <Tabs
          variant="pill"
          // A stored `plugins` or `skills` subtab predates these two tabs; the MCP tab is the honest fallback.
          value={props.subtab === "lsps" ? "lsps" : "mcps"}
          onValueChange={(value) => {
            if (value === "mcps" || value === "lsps") props.onSubtab(value)
          }}
          className="settings-extensions-tabs settings-subtabs"
        >
          <Tabs.List>
            <Tabs.Trigger value="mcps">{language.t("settings.extensions.tab.mcps")}</Tabs.Trigger>
            <Tabs.Trigger value="lsps">{language.t("project.settings.extensions.tab.lsps")}</Tabs.Trigger>
          </Tabs.List>

          <Tabs.Content value="mcps">
            <div className="settings-section">
              <SectionHeading description={language.t("settings.extensions.availableAll")} />
              <SettingsList variant="catalog">
                {mcps.length === 0 && (
                  <p className="settings-extension-state">
                    {language.t("project.settings.extensions.empty.mcps.title")}
                  </p>
                )}
                {mcps.map((item) => {
                  const busy = () => {
                    const target = toggleMcp.isPending ? toggleMcp.variables : undefined

                    return (Predicate.isString(target) ? target : target?.name) === item.name
                  }

                  // The dot shows the status, as in the MCPs dialog; the words stay for assistive technology.
                  const label = () =>
                    item.status.status === "pending" ? undefined : language.t(statusLabels[item.status.status])

                  return (
                    <div className="settings-extension-row settings-mcp-row" data-status={item.status.status}>
                      <div className="settings-extension-lead">
                        <span className="settings-mcp-status">
                          <span className="mcp-status-dot" data-status={item.status.status} aria-hidden="true" />
                        </span>
                        <TruncatedText text={item.name} className="settings-extension-name" />
                      </div>
                      <div className="settings-extension-trailing">
                        {item.status.status === "failed" && (
                          <Button
                            size="small"
                            variant="ghost-muted"
                            className="mcp-status-action"
                            aria-label={language.t("dialog.mcp.error.viewLabel", {
                              name: item.name,
                            })}
                            onClick={() =>
                              dialog.show(() => <DialogMcp directory={location().directory} server={item.name} />)
                            }
                          >
                            {language.t("dialog.mcp.error.view")}
                          </Button>
                        )}
                        {item.status.status === "needs_auth" && item.integrationID ? (
                          <Button
                            size="small"
                            variant="ghost-muted"
                            className="mcp-status-action"
                            disabled={busy()}
                            aria-busy={busy()}
                            aria-label={language.t("dialog.mcp.signIn.open", {
                              name: item.name,
                            })}
                            onClick={() => toggle(item.name)}
                          >
                            {language.t(busy() ? "dialog.mcp.signingIn" : "dialog.mcp.signIn")}
                          </Button>
                        ) : (
                          <Switch
                            checked={item.status.status !== "disabled"}
                            disabled={item.status.status === "pending" || busy()}
                            description={label()}
                            className="[&_[data-slot=switch-description]]:sr-only"
                            onChange={(enabled) => {
                              if (toggleMcp.isPending) return
                              toggleMcp.mutate({
                                name: item.name,
                                enabled,
                              })
                            }}
                          >
                            <span className="sr-only">{item.name}</span>
                          </Switch>
                        )}
                      </div>
                    </div>
                  )
                })}
              </SettingsList>
            </div>
          </Tabs.Content>

          <Tabs.Content value="lsps">
            <div className="settings-section">
              <SectionHeading description={language.t("project.settings.extensions.lsp.description")} />
              {!languageServers.isPending && !languageServers.isError ? (
                <SettingsList variant="catalog">
                  {configuredLanguageServersState.servers.length > 0 ? (
                    configuredLanguageServersState.servers.map((server) => (
                      <div className="settings-extension-row" data-status={server.disabled ? "disabled" : "connected"}>
                        <div className="settings-extension-lead">
                          <span className="settings-mcp-status">
                            <span
                              className="mcp-status-dot"
                              data-status={server.disabled ? "disabled" : "connected"}
                              aria-hidden="true"
                            />
                          </span>
                          <TruncatedText text={server.name} className="settings-extension-name" />
                        </div>
                        <div className="settings-extension-trailing">
                          <span className="settings-extension-note">
                            {server.disabled
                              ? language.t("project.settings.extensions.lsp.status.disabled")
                              : server.extensions.length > 0
                                ? server.extensions.join(", ")
                                : language.t("project.settings.extensions.lsp.status.enabled")}
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="settings-extension-state">
                      {language.t(
                        configuredLanguageServersState.disabled
                          ? "project.settings.extensions.lsp.disabled.title"
                          : "project.settings.extensions.lsp.empty.title",
                      )}
                    </p>
                  )}
                </SettingsList>
              ) : languageServers.isError ? (
                <div className="settings-extension-state">
                  <span>{language.t("settings.providers.config.failed")}</span>
                  <Button size="small" variant="ghost" onClick={() => void languageServers.refetch()}>
                    {language.t("common.retry")}
                  </Button>
                </div>
              ) : (
                <div className="settings-extension-state">
                  <Loader />
                  <span>{language.t("common.loading")}</span>
                </div>
              )}
            </div>
          </Tabs.Content>
        </Tabs>
      </div>
    </>
  )
}
