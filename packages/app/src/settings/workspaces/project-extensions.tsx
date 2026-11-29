/** @jsxImportSource react */
import { clsx } from "clsx"
import { Icon } from "@aicraft/ui/icon"
import { Switch } from "@aicraft/ui/switch"
import { Tabs } from "@aicraft/ui/tabs"
import { Button } from "@aicraft/ui/button"
import { useQuery } from "@tanstack/react-query"
import { JSX, useEffect, useMemo } from "react"
import { Component } from "@aicraft/ui/react"
import { useLanguage } from "@/runtime/i18n/language"
import { useMcpToggle } from "@/providers/connect/mcp"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { ProjectFolderMissing } from "./project-folder-missing"
import { configuredLanguageServers } from "./project-lsp"
import { SettingsList } from "@/settings/list"
import { SettingsPageHeader } from "@/settings/page-header"
const ExtensionCard: Component<{
  children: JSX.Element
}> = (props) => <SettingsList variant="catalog">{props.children}</SettingsList>
const ExtensionRow: Component<{
  icon: "mcp" | "code"
  name: string
  description?: JSX.Element
  children?: JSX.Element
}> = (props) => (
  <div className="settings-extension-row project-settings-extension-row">
    <div className="settings-extension-lead">
      <Icon name={props.icon} className="project-settings-extension-row-icon" />
      <div className="project-settings-extension-row-copy">
        <span className="project-settings-extension-row-name settings-extension-name">{props.name}</span>
        {props.description && <span className="project-settings-extension-row-description">{props.description}</span>}
      </div>
    </div>
    {props.children}
  </div>
)
const ProjectSectionHeader: Component<{
  empty: boolean
  action: JSX.Element
}> = (props) => {
  const language = useLanguage()
  return (
    <div className="project-settings-extension-section-header">
      <div className="project-settings-extension-section-copy">
        <span>
          {props.empty
            ? language.t("project.settings.extensions.empty.mcps.title")
            : language.t("project.settings.extensions.added")}
        </span>
        {props.empty && (
          <span className="project-settings-extension-empty-description">
            {language.t("project.settings.extensions.empty.mcps.description")}
          </span>
        )}
      </div>
      {props.action}
    </div>
  )
}
const SharedSection: Component<{
  count: number
  children: JSX.Element
}> = (props) => {
  const language = useLanguage()
  const [open, setOpen] = createSignal(false)
  return (
    props.count > 0 && (
      <div className="project-settings-shared">
        <button
          type="button"
          className="settings-models-group-trigger project-settings-shared-trigger"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="settings-models-group-chevron">
            <Icon
              name="fill-triangle-down"
              size="small"
              className={clsx({
                "project-settings-shared-chevron": true,
                open: open,
              })}
            />
          </span>
          <span className="project-settings-shared-label">
            <span className="settings-models-group-title">{language.t("project.settings.extensions.shared")}</span>
            <span className="project-settings-shared-count">{props.count}</span>
          </span>
        </button>
        {open && <ExtensionCard>{props.children}</ExtensionCard>}
      </div>
    )
  )
}
const ProjectLanguageServers: Component = () => {
  const language = useLanguage()
  const server = useServerSDK()
  const location = useWorkspaceLocation()
  const config = useQuery(() => ({
    queryKey: [server.scope, "settings-project-language-servers", location().directory],
    enabled: server.connection.status() === "connected",
    queryFn: () =>
      server.api.config.get({
        location: {
          directory: location().directory,
        },
      }),
  }))
  const configured = useMemo(
    () => configuredLanguageServers(config.isPending || config.isError ? [] : (config.data ?? [])),
    [],
  )
  const empty = () => !config.isPending && !config.isError && configured.servers.length === 0
  useEffect(() => {
    return server.event.on("config.updated", (event) => {
      if (event.location && event.location.directory !== location().directory) return
      void config.refetch()
    })
  }, [])
  return (
    <div className="project-settings-extension-section">
      <div className="project-settings-extension-section-header">
        <div className="project-settings-extension-section-copy">
          <span>
            {language.t(
              empty()
                ? configured.disabled
                  ? "project.settings.extensions.lsp.disabled.title"
                  : "project.settings.extensions.lsp.empty.title"
                : "project.settings.extensions.lsp.configured",
            )}
          </span>
          {empty() && (
            <span className="project-settings-extension-empty-description">
              {language.t(
                configured.disabled
                  ? "project.settings.extensions.lsp.disabled.description"
                  : "project.settings.extensions.lsp.empty.description",
              )}
            </span>
          )}
        </div>
        <span>{language.t("project.settings.extensions.lsp.description")}</span>
      </div>
      {!config.isPending ? (
        !config.isError ? (
          configured.servers.length > 0 && (
            <ExtensionCard>
              {configured.servers.map((item) => (
                <ExtensionRow
                  icon="code"
                  name={item.name}
                  description={item.extensions.length ? <bdi dir="ltr">{item.extensions.join(", ")}</bdi> : undefined}
                >
                  <span className="project-settings-extension-row-status">
                    {language.t(
                      item.disabled
                        ? "project.settings.extensions.lsp.status.disabled"
                        : "project.settings.extensions.lsp.status.enabled",
                    )}
                  </span>
                </ExtensionRow>
              ))}
            </ExtensionCard>
          )
        ) : (
          <div className="project-settings-extension-section-copy" role="status">
            <span className="project-settings-extension-empty-description">
              {language.t("project.settings.extensions.lsp.loadFailed")}
            </span>
            <Button variant="ghost-muted" onClick={() => void config.refetch()}>
              {language.t("project.settings.extensions.lsp.retry")}
            </Button>
          </div>
        )
      ) : (
        <p className="project-settings-extension-empty-description">{language.t("common.loading")}</p>
      )}
    </div>
  )
}

// MCP servers and language servers are the two things a project configures for itself; plugins and skills belong to
// the catalog, so this page shows only the two tabs it can actually change.
export const ProjectSettingsExtensions: Component<{
  subtab?: "mcps" | "plugins" | "skills" | "lsps"
  onSubtab: (value: "mcps" | "plugins" | "skills" | "lsps") => void
}> = (props) => {
  const language = useLanguage()
  const serverSDK = useServerSDK()
  const directorySDK = useWorkspaceLocation()
  const data = useData()
  const toggleMcp = useMcpToggle(() => directorySDK().directory)

  // A stored `plugins` or `skills` subtab predates this page's two tabs; the first tab is the honest fallback.
  const tab = () => (props.subtab === "lsps" ? "lsps" : "mcps")
  useEffect(() => {
    if (serverSDK.connection.status() !== "connected") return
    const ref = {
      directory: directorySDK().directory,
    }
    void Promise.all([data.location.mcp.server.sync(), data.location.mcp.server.sync(ref)]).catch(() => undefined)
  }, [])
  const globalMcpNames = useMemo(
    () => [...new Set((data.location.mcp.server.list() ?? []).map((server) => server.name))].sort(),
    [],
  )
  const projectMcpNames = useMemo(() => {
    const shared = new Set(globalMcpNames)
    return (
      data.location.mcp.server.list({
        directory: directorySDK().directory,
      }) ?? []
    )
      .map((server) => server.name)
      .filter((name) => !shared.has(name))
      .sort()
  }, [globalMcpNames])
  const mcpEnabled = (name: string) =>
    data.location.mcp.server
      .list({
        directory: directorySDK().directory,
      })
      ?.find((server) => server.name === name)?.status.status === "connected"
  const mcpRows = (items: string[]) =>
    items.map((name) => (
      <ExtensionRow icon="mcp" name={name}>
        <Switch
          checked={mcpEnabled(name)}
          disabled={toggleMcp.isPending && toggleMcp.variables === name}
          hideLabel
          onChange={() => {
            if (toggleMcp.isPending) return
            toggleMcp.mutate(name)
          }}
        >
          {name}
        </Switch>
      </ExtensionRow>
    ))
  return (
    <>
      <SettingsPageHeader
        title={language.t("settings.tab.extensions")}
        description={language.t("project.settings.extensions.description")}
      />

      <div className="settings-tab-body">
        <ProjectFolderMissing />
        <Tabs
          variant="pill"
          value={tab()}
          onChange={(value) => {
            if (value === "mcps" || value === "lsps") props.onSubtab(value)
          }}
          className="project-settings-extension-tabs settings-subtabs"
        >
          <Tabs.List>
            <Tabs.Trigger value="mcps">{language.t("settings.extensions.tab.mcps")}</Tabs.Trigger>
            <Tabs.Trigger value="lsps">{language.t("project.settings.extensions.tab.lsps")}</Tabs.Trigger>
          </Tabs.List>

          <Tabs.Content value="mcps">
            <div className="project-settings-extension-section">
              <ProjectSectionHeader
                empty={projectMcpNames.length === 0}
                action={<span>{language.t("settings.extensions.manageConfig")}</span>}
              />
              {projectMcpNames.length > 0 && <ExtensionCard>{mcpRows(projectMcpNames)}</ExtensionCard>}
              <SharedSection count={globalMcpNames.length}>{mcpRows(globalMcpNames)}</SharedSection>
            </div>
          </Tabs.Content>
          <Tabs.Content value="lsps">
            <ProjectLanguageServers />
          </Tabs.Content>
        </Tabs>
      </div>
    </>
  )
}
