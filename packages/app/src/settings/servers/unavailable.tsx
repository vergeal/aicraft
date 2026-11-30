/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button";
import { useDialog } from "@aicraft/ui/context/dialog";
import { Icon } from "@aicraft/ui/icon";
import { JSX, useState, ReactNode } from "react";
import { useLanguage } from "@/runtime/i18n/language";
import { useGlobal } from "@/runtime/server/runtime";
import { ServerConnection } from "@/runtime/server/registry";
import { DialogServer } from "@/servers/connect/dialog";
import { SettingsList } from "@/settings/list";
import { SettingsPageHeader } from "@/settings/page-header";
import type { SettingsServer } from "./inventory";
import { transition, type RetryState } from "./unavailable-machine";
/** A per-server page while its server is unreachable. */
export function SettingsServerUnavailable(props: {
  entry: SettingsServer;
  title: string;
  description: string;
  headerAction?: ReactNode;
  /** Opens the Servers page, for servers this page cannot edit. */
  onManage: () => void;
  onServerChange: (server: ServerConnection.Any) => void;
}) {
  const language = useLanguage();
  const dialog = useDialog();
  const global = useGlobal();
  const [retryState, setRetryState] = useState<RetryState>({
    status: "idle"
  });
  const retrying = () => retryState.status === "retrying";
  const retryError = () => {
    const current = retryState;
    return current.status === "failed" ? current.message : undefined;
  };
  const http = () => props.entry.connection?.type === "http" && !ServerConnection.builtin(props.entry.connection) ? props.entry.connection : undefined;
  const retry = () => {
    if (retrying()) return;
    setRetryState(current => transition(current, {
      type: "retry.started"
    }));
    void global.servers.retry().then(() => setRetryState(current => transition(current, {
      type: "retry.succeeded"
    })), error => setRetryState(current => transition(current, {
      type: "retry.failed",
      message: error instanceof Error ? error.message : String(error)
    })));
  };
  const edit = () => {
    const server = http();
    if (!server) return props.onManage();
    void dialog.push(() => <DialogServer mode="edit" server={server} onSave={props.onServerChange} />);
  };
  return <>
      <SettingsPageHeader title={props.title} description={props.description} actions={props.headerAction} />
      <div className="settings-tab-body">
        <SettingsList>
          <div className="settings-server-unavailable" role="status">
            <Icon name="outline-hexagonal-warning" className="settings-server-unavailable-icon" />
            <div className="settings-server-unavailable-title">
              {language.t("settings.server.unreachable.title", {
              server: props.entry.name
            })}
            </div>
            <div className="settings-server-unavailable-description">
              {language.t("settings.server.unreachable.description", {
              server: props.entry.name
            })}
            </div>
            {retryError() && <div className="settings-server-unavailable-error" role="alert">
                  {language.t("settings.server.unreachable.retryFailed", {
              error: retryError()
            })}
                </div>}
            <div className="settings-server-unavailable-actions">
              <Button size="normal" variant="contrast" icon="refresh" disabled={retrying()} onClick={retry}>
                {language.t("settings.server.unreachable.retry")}
              </Button>
              <Button size="normal" variant="ghost-muted" onClick={edit}>
                {language.t("settings.server.unreachable.edit")}
              </Button>
            </div>
          </div>
        </SettingsList>
      </div>
    </>;
}
