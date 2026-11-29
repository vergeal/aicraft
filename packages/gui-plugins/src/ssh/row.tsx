/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Menu } from "@aicraft/ui/menu"
import { Loader } from "@aicraft/ui/loader"
import { usePlugin, type ServerRow } from "@aicraft/aix/gui"
import { sshName } from "./name"
import type { SshController } from "./state"
export default function SshRow(props: { row: ServerRow; id: string; ssh: SshController }) {
  const plugin = usePlugin()
  const pending = () => props.ssh.pending(props.id)
  return (
    props.ssh.item(props.id) &&
    (() => {
      const indicator = () => {
        if (props.ssh.item(props.id).stage === "ready")
          return (
            props.row.health() ?? {
              healthy: true,
            }
          )
        if (props.ssh.item(props.id).stage === "incompatible")
          return {
            healthy: false,
            incompatible: true,
          }
        if (props.ssh.item(props.id).stage === "failed")
          return {
            healthy: false,
          }
        return undefined
      }
      return (
        <div className="settings-servers-row">
          <div className="settings-servers-lead">
            <props.row.Indicator
              health={indicator()}
              connecting={props.ssh.item(props.id).stage === "connecting"}
              auth={props.ssh.item(props.id).stage === "authentication"}
            />
            <div className="settings-servers-copy">
              <span className="flex min-w-0 items-center gap-1">
                <bdi
                  className="settings-servers-name truncate"
                  dir={props.ssh.item(props.id).config.name ? "auto" : "ltr"}
                >
                  {sshName(props.ssh.item(props.id).config)}
                </bdi>
                <span className="shrink-0 rounded-[3px] border border-v2-border-border-base px-1 py-0.5 text-[9px] leading-none text-v2-text-text-muted">
                  {plugin.t("label")}
                </span>
              </span>
              {props.ssh.item(props.id).stage === "authentication" ? (
                <span className="settings-servers-meta">{plugin.t("stage.authentication")}</span>
              ) : (
                props.row.health()?.version && (
                  <span className="settings-servers-meta">v{props.row.health()?.version}</span>
                )
              )}
            </div>
          </div>
          <div className="settings-servers-actions">
            {(props.ssh.item(props.id).stage === "authentication" || pending()) && (
              <Button
                size="small"
                variant="ghost-muted"
                disabled={pending()}
                aria-busy={pending()}
                onClick={() => props.ssh.connect(props.ssh.item(props.id).config)}
              >
                {pending() && <Loader className="size-3.5" />}
                {pending() ? plugin.t("session.connecting") : plugin.t("action.authenticate")}
              </Button>
            )}
            <Menu gutter={4} modal={false} placement="bottom-end">
              <Menu.Trigger
                as={IconButton}
                variant="ghost-muted"
                size="small"
                icon={<Icon name="outline-dots" />}
                aria-label={plugin.t("common.moreOptions")}
              />
              {createPortal(
                <Menu.Content>
                  <Menu.Group>
                    <Menu.GroupLabel>{plugin.t("server.menu.label")}</Menu.GroupLabel>
                    <props.row.Items />
                    <Menu.Separator />
                    <Menu.Item onSelect={() => void props.row.remove()}>{plugin.t("menu.delete")}</Menu.Item>
                  </Menu.Group>
                </Menu.Content>,
                document.body,
              )}
            </Menu>
          </div>
        </div>
      )
    })()
  )
}
