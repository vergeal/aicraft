/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { useKeyed, usePlugin } from "@aicraft/aix/gui"
import { sshName } from "./name"
import type { SshController } from "./state"
/** The visit to a routed tab in which authentication was offered. Shared by the window's covers. */
export type SshOffer = {
  visit: object | undefined
}
export function SshCover(props: { id: string; visit: object; ssh: SshController; offer: SshOffer }) {
  const plugin = usePlugin()
  const dialog = useDialog()
  const item = () => props.ssh.item(props.id)

  // Offer authentication once per visit to a tab. Cancelling must not immediately reopen the prompt, and a sign-in
  // requested again after the server was ready (a new cover) shows the Authenticate button without a dialog.
  // Background hosts never open a dialog here. A new object for each change, so every change is considered.
  useKeyed(
    () => {
      const current = item()
      if (current?.stage !== "authentication" || current.authenticatingElsewhere || dialog.active) return
      return {
        config: current.config,
        visit: props.visit,
      }
    },
    (offer) => {
      if (props.offer.visit === offer.visit) return
      props.offer.visit = offer.visit
      props.ssh.connect(offer.config)
    },
  )
  const current = item()
  return (
    current &&
    (() => {
      const row = current
      const connecting = () => props.ssh.pending(props.id)
      return (
        <section
          data-component="ssh-connection-panel"
          className="flex h-full min-h-0 flex-col items-center justify-center gap-4 overflow-y-auto bg-v2-background-bg-base px-6 py-8 text-center"
        >
          <Icon name="lock" size="large" className="text-v2-icon-icon-muted" />
          <div className="flex max-w-sm flex-col items-center gap-2" role="status" aria-live="polite">
            <h2 className="text-16-medium text-v2-text-text-base">{plugin.t("session.disconnected")}</h2>
            <bdi dir="auto" className="max-w-full break-all text-13-regular text-v2-text-text-muted">
              {sshName(row.config)}
            </bdi>
            <p className="text-13-regular text-v2-text-text-muted">{plugin.t("session.reconnectDescription")}</p>
          </div>
          {row.error && (
            <p role="alert" className="max-w-sm text-13-regular text-v2-text-text-muted">
              {plugin.t(`error.${row.error}`)}
            </p>
          )}
          <Button
            variant="neutral"
            disabled={connecting()}
            aria-busy={connecting()}
            onClick={() => props.ssh.connect(row.config)}
          >
            {connecting() && <Loader className="size-3.5" />}
            {connecting()
              ? plugin.t("session.connecting")
              : row.stage === "authentication"
                ? plugin.t("action.authenticate")
                : plugin.t("session.reconnect")}
          </Button>
        </section>
      )
    })()
  )
}
