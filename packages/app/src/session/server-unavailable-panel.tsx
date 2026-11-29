/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Icon } from "@aicraft/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { useServer } from "@/runtime/server/current"
import { selectServerVersion } from "@/runtime/server/health-machine"
import { type ServerConnection, useServers } from "@/runtime/server/registry"
export function ServerUnavailablePanel(props: { reason: "incompatible" | "unreachable"; onClose?: () => void }) {
  const language = useLanguage()
  const server = useServer()
  const servers = useServers()
  return (
    <div className="flex-1 min-h-0 overflow-hidden">
      <div className="h-full px-6 pb-42 -mt-4 flex flex-col items-center justify-center text-center gap-4">
        <Icon name="outline-hexagonal-warning" size="large" className="text-v2-state-fg-danger" />
        <div className="flex flex-col items-center gap-2">
          <div className="text-16-medium text-text max-w-md">
            {props.reason === "incompatible"
              ? language.t("session.error.incompatible")
              : language.t("session.error.unreachable")}
          </div>
          <div className="text-13-regular text-text-weak max-w-md">
            {props.reason === "incompatible"
              ? language.t("session.error.incompatible.description", {
                  server: servers.label(server.conn),
                  version: selectServerVersion(server.health) ?? "1",
                })
              : language.t("session.error.unreachable.description", {
                  server: servers.label(server.conn),
                })}
          </div>
        </div>
        {props.onClose && (
          <Button variant="neutral" size="normal" icon="xmark-small" onClick={() => props.onClose?.()}>
            {language.t("session.error.notFound.closeTab")}
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * Shown instead of a session or draft while its server rejects our credentials. Signing in again goes through the same
 * flows as Home: the edit dialog for an HTTP server, the plugin's connect for a contributed one.
 */
export function ServerSignedOutPanel(props: { conn: ServerConnection.Any }) {
  const language = useLanguage()
  const servers = useServers()
  const dialog = useDialog()
  const signIn = () => {
    const conn = props.conn
    if (conn.type === "plugin") {
      void conn.connect?.()
      return
    }
    if (conn.type !== "http") return
    void import("@/servers/connect/dialog").then(({ DialogServer }) =>
      dialog.show(() => <DialogServer mode="edit" server={conn} />),
    )
  }
  return (
    <div className="flex-1 min-h-0 overflow-hidden">
      <div className="h-full px-6 pb-42 -mt-4 flex flex-col items-center justify-center text-center gap-4">
        <Icon name="lock" size="large" className="text-v2-icon-icon-muted" />
        <div className="flex flex-col items-center gap-2">
          <div className="text-16-medium text-text max-w-md">{language.t("session.error.signedOut")}</div>
          <div className="text-13-regular text-text-weak max-w-md">
            {language.t("session.error.signedOut.description", {
              server: servers.label(props.conn),
            })}
          </div>
        </div>
        {(props.conn.type === "http" || (props.conn.type === "plugin" && !!props.conn.connect)) && (
          <Button variant="contrast" size="normal" onClick={signIn}>
            {language.t("session.error.signedOut.signIn")}
          </Button>
        )}
      </div>
    </div>
  )
}
