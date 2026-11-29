/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { Menu } from "@aicraft/ui/menu"
import { useLanguage } from "@/runtime/i18n/language"
import { useGlobal } from "@/runtime/server/runtime"
import type { ServerHealth } from "@/runtime/server/health-machine"
import { ServerHealthIndicator } from "@/servers/registry/row"
import { ServerLabel } from "@/servers/registry/label"
import { useSettingsSurface } from "@/settings/surface"
import { settingsServerReachable, useSettingsServers, type SettingsServer } from "./inventory"

/** Chooses the server per-server pages show; renders nothing with one server. */
export function SettingsServerSwitcher() {
  const language = useLanguage()
  const global = useGlobal()
  const surface = useSettingsSurface()
  const servers = useSettingsServers()
  const health = (server: SettingsServer) => global.servers.health[server.key]
  const unreachable = (server: SettingsServer) => !settingsServerReachable(server, health(server))
  return (
    servers().length > 1 &&
    surface.server() && (
      <Menu placement="bottom-end" gutter={6} modal={false}>
        <Menu.Trigger
          as={Button}
          size="small"
          variant="outline"
          className="settings-server-switcher"
          data-action="settings-server-select"
        >
          <ServerDot
            health={health(servers().length > 1 && surface.server())}
            unreachable={unreachable(servers().length > 1 && surface.server())}
          />
          <span className="settings-server-switcher-label">{language.t("settings.server.switcher.label")}</span>
          <ServerLabel
            className="settings-server-switcher-name"
            server={(servers().length > 1 && surface.server()).connection}
            name={(servers().length > 1 && surface.server()).name}
          />
          <Icon name="chevron-down" className="settings-server-switcher-chevron" />
        </Menu.Trigger>
        {createPortal(
          <Menu.Content className="settings-server-switcher-menu">
            <Menu.RadioGroup
              value={(servers().length > 1 && surface.server()).key}
              onChange={(key) => surface.selectServer(key)}
            >
              {servers().map((server) => (
                <Menu.RadioItem value={server.key} closeOnSelect>
                  <ServerDot health={health(server)} unreachable={unreachable(server)} />
                  <ServerLabel
                    className="settings-server-switcher-option"
                    server={server.connection}
                    name={server.name}
                    hint
                  />
                  {unreachable(server) && (
                    <span className="settings-server-switcher-status">
                      {language.t("settings.server.switcher.unreachable")}
                    </span>
                  )}
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
            <Menu.Separator />
            <Menu.Item onSelect={() => surface.select("servers")}>
              <span className="settings-server-switcher-icon">
                <Icon name="server" />
              </span>
              {language.t("settings.server.switcher.manage")}
            </Menu.Item>
          </Menu.Content>,
          document.body,
        )}
      </Menu>
    )
  )
}
function ServerDot(props: { health: ServerHealth | undefined; unreachable: boolean }) {
  return (
    <span className="settings-server-switcher-icon">
      <ServerHealthIndicator health={health} />
    </span>
  )
}
