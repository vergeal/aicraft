/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Menu } from "@aicraft/ui/menu"
import { useMemo } from "react"
import { usePlugin, type IpcClient, type ServerRow } from "@aicraft/aix/gui"
import type { Wsl, WslServersState } from "./contract"
import { wslRowView } from "./row-view"
export default function WslRow(props: {
  row: ServerRow
  distro: string
  state: () => WslServersState | undefined
  api: () => IpcClient<(typeof Wsl)["spec"]> | undefined
  run: (action: () => Promise<void>) => void
}) {
  const plugin = usePlugin()
  const view = useMemo(() => wslRowView(props.state(), props.distro), [])
  return (
    props.api() && (
      <div className="settings-servers-row">
        <div className="settings-servers-lead">
          <props.row.Indicator health={props.row.health()} />
          <div className="settings-servers-copy">
            <span className="flex min-w-0 items-center gap-1">
              <span className="settings-servers-name">{props.distro}</span>
              <span className="shrink-0 rounded-[3px] border border-v2-border-border-base px-1 py-0.5 text-[9px] leading-none text-v2-text-text-muted">
                {plugin.t("server.label")}
              </span>
            </span>
            <span className="settings-servers-meta">{view.version && `v${view.version}`}</span>
          </div>
        </div>
        <div className="settings-servers-actions">
          {view.button && (
            <Button
              size="small"
              disabled={view.button.disabled}
              onClick={() => {
                const api = props.api()
                if (!api) return
                void props.run(() =>
                  api.installAicraft({
                    name: props.distro,
                  }),
                )
              }}
            >
              {plugin.t(view.button.label)}
            </Button>
          )}
          <Menu modal={false}>
            <Menu.Trigger asChild>
              <IconButton
                variant="ghost-muted"
                size="small"
                icon={<Icon name="outline-dots" />}
                aria-label={plugin.t("common.moreOptions")}
              />
            </Menu.Trigger>
            {createPortal(
              <Menu.Content>
                <Menu.Group>
                  <Menu.GroupLabel>{plugin.t("server.menu.label")}</Menu.GroupLabel>
                  <props.row.Items />
                  <Menu.Separator />
                  <Menu.Item disabled={!view.removable} onSelect={() => props.run(() => props.row.remove())}>
                    {plugin.t("menu.remove")}
                  </Menu.Item>
                </Menu.Group>
              </Menu.Content>,
              document.body,
            )}
          </Menu>
        </div>
      </div>
    )
  )
}
