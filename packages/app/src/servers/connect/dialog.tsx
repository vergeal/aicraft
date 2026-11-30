/** @jsxImportSource react */
import type { KeyboardEvent } from "react"
import { Button } from "@aicraft/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from "@aicraft/ui/dialog"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { TextInput } from "@aicraft/ui/text-input"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Suspense, lazy } from "react"
import { Component } from "@aicraft/ui/react"
import { useGlobal } from "@/runtime/server/runtime"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useTabs } from "@/shell/tabs/tabs"
import { isServerUnauthorized } from "@/runtime/server/health-machine"
import { usePlatform } from "@/runtime/platform/platform"
import { cameraHint, createCameraAvailability } from "./camera"
import { createServerConnectController } from "./controller"
import type { ServerConnectField, ServerOriginal } from "./machine"
import { ConnectMethodSwitch } from "./method"
import "@/settings/settings.css"
const PairingScanner = lazy(() =>
  import("./scanner").then((module) => ({
    default: module.PairingScanner,
  })),
)
export const DialogServer: Component<{
  mode: "add" | "edit"
  server?: ServerConnection.Http
  onSave?: (server: ServerConnection.Http) => void
}> = (props) => {
  const dialog = useDialog()
  const language = useLanguage()
  const platform = usePlatform()
  const servers = useServers()
  const global = useGlobal()
  const tabs = useTabs()
  const camera = createCameraAvailability()
  const edited = props.mode === "edit" ? props.server : undefined
  const originalOf = (server: ServerConnection.Http): ServerOriginal => ({
    url: server.http.url,
    displayName: server.displayName,
    password: server.http.password,
    unauthorized: isServerUnauthorized(global.servers.health[ServerConnection.key(server)]),
  })
  // The registry row for the server being edited, looked up live: the dialog must notice when it is
  // removed or replaced while it is open.
  const original = () => {
    const server = servers.list.find(
      (item): item is ServerConnection.Http => item.type === "http" && item.http.url === edited?.http.url,
    )
    return server && originalOf(server)
  }
  const form = createServerConnectController({
    surface: "dialog",
    target: edited
      ? {
          kind: "edit",
          original: original() ?? originalOf(edited),
        }
      : {
          kind: "add",
        },
    original,
    removeTabs: (key) => tabs.removeServer(key),
    // Close first: onSave may open the next dialog, such as the folder picker an interrupted action continues with.
    onClose: (saved) => {
      dialog.close()
      if (saved) props.onSave?.(saved)
    },
  })
  const view = form.view
  const submit = () =>
    form.dispatch({
      type: "submitted",
    })
  const change = (field: ServerConnectField, value: string) =>
    form.dispatch({
      type: "field.changed",
      field,
      value,
    })
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // A key that confirms an IME candidate is not a submit.
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
    event.preventDefault()
    submit()
  }
  const title = props.mode === "add" ? language.t("dialog.server.add.title") : language.t("dialog.server.edit.title")

  // Rendered under the field the machine blamed, so a rejected password does not redden the address field.
  const error = (field: ServerConnectField) =>
    view.errorField === field && (
      <span id="dialog-server-error" className="settings-server-dialog-error" role="alert">
        {view.error}
      </span>
    )
  const submitLabel = (() => {
    if (view.busy) return language.t("dialog.server.add.checking")
    if (props.mode === "add") return language.t("dialog.server.add.button")
    return language.t("common.save")
  })()
  return (
    <Dialog fit className="settings-server-dialog">
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <DialogBody className="flex w-full min-w-0 flex-1 flex-col">
        {!view.scanning ? (
          <div className="flex w-full min-w-0 flex-col gap-4">
            {/* Context, not a result: keep the signed-out notice while an error explains what just failed. */}
            {view.signedOut && (
              <p className="settings-server-dialog-notice" role="status">
                <Icon name="lock" size="small" />
                <span>{language.t("dialog.server.signedOut")}</span>
              </p>
            )}
            {view.draft.method === "password" ? (
              <div className="flex w-full min-w-0 flex-col gap-1.5">
                <label htmlFor="dialog-server-url" className="settings-server-dialog-label">
                  {language.t("dialog.server.add.url")}
                </label>
                <TextInput
                  id="dialog-server-url"
                  type="text"
                  appearance="large"
                  className="!w-full self-stretch"
                  dir="ltr"
                  spellCheck={false}
                  autoCapitalize="off"
                  value={view.draft.url}
                  placeholder={language.t("dialog.server.add.placeholder")}
                  invalid={view.errorField === "url"}
                  disabled={view.disabled}
                  autoFocus
                  aria-describedby={view.errorField === "url" ? "dialog-server-error" : undefined}
                  onInput={(event) => change("url", event.currentTarget.value)}
                  onKeyDown={keyDown}
                />
                {error("url")}
              </div>
            ) : (
              <div className="flex w-full min-w-0 flex-col gap-1.5">
                <label htmlFor="dialog-server-link" className="settings-server-dialog-label">
                  {language.t("server.connect.link")}
                </label>
                <TextInput
                  id="dialog-server-link"
                  type="text"
                  appearance="large"
                  className="!w-full self-stretch"
                  dir="ltr"
                  spellCheck={false}
                  autoCapitalize="off"
                  value={view.draft.link}
                  placeholder={language.t("server.connect.link.placeholder")}
                  invalid={view.errorField === "link"}
                  disabled={view.disabled}
                  autoFocus
                  aria-describedby={view.errorField === "link" ? "dialog-server-error" : undefined}
                  onInput={(event) => change("link", event.currentTarget.value)}
                  onKeyDown={keyDown}
                />
                {error("link")}
              </div>
            )}
            <div className="flex w-full min-w-0 flex-col gap-1.5">
              <label htmlFor="dialog-server-name" className="settings-server-dialog-label">
                {language.t("dialog.server.add.name")}
              </label>
              <TextInput
                id="dialog-server-name"
                type="text"
                appearance="large"
                className="!w-full self-stretch"
                value={view.draft.name}
                placeholder={language.t("dialog.server.add.namePlaceholder")}
                disabled={view.disabled}
                onInput={(event) => change("name", event.currentTarget.value)}
                onKeyDown={keyDown}
              />
            </div>
            {view.draft.method === "password" && (
              <div className="flex w-full min-w-0 flex-col gap-1.5">
                <label htmlFor="dialog-server-password" className="settings-server-dialog-label">
                  {language.t("dialog.server.add.password")}
                </label>
                <TextInput
                  id="dialog-server-password"
                  type="password"
                  appearance="large"
                  className="!w-full self-stretch"
                  value={view.draft.password}
                  placeholder={language.t("dialog.server.add.passwordPlaceholder")}
                  invalid={view.errorField === "password"}
                  disabled={view.disabled}
                  aria-describedby={
                    view.errorField === "password"
                      ? "dialog-server-password-hint dialog-server-error"
                      : "dialog-server-password-hint"
                  }
                  onInput={(event) => change("password", event.currentTarget.value)}
                  onKeyDown={keyDown}
                />
                <span id="dialog-server-password-hint" className="settings-server-dialog-hint">
                  {language.t("server.connect.password.hint")}
                </span>
                {error("password")}
              </div>
            )}
            {view.draft.method === "link" &&
              platform.platform === "web" &&
              (camera.available || camera.supported ? (
                <Button
                  variant="neutral"
                  size="large"
                  className="!w-full self-stretch"
                  disabled={view.disabled || !camera.available}
                  onClick={() =>
                    form.dispatch({
                      type: "scan.started",
                    })
                  }
                >
                  {language.t("server.connect.scan")}
                </Button>
              ) : (
                <span className="settings-server-dialog-hint">{language.t(cameraHint())}</span>
              ))}
            <ConnectMethodSwitch
              method={view.draft.method}
              disabled={view.disabled}
              onChange={(method) =>
                form.dispatch({
                  type: "method.changed",
                  method,
                })
              }
            />
          </div>
        ) : (
          <Suspense fallback={<p role="status">{language.t("server.connect.camera.starting")}</p>}>
            <PairingScanner
              onCancel={() => {
                form.dispatch({
                  type: "scan.cancelled",
                })
                void camera.refetch()
              }}
              redeem={form.redeem}
              onScan={(link) =>
                form.dispatch({
                  type: "scan.completed",
                  link,
                })
              }
            />
          </Suspense>
        )}
      </DialogBody>
      {!view.scanning && (
        <DialogFooter>
          {/* Cancel stays live while connecting: closing disposes the attempt, which stops its timer. */}
          <Button variant="neutral" onClick={() => dialog.close()}>
            {language.t("common.cancel")}
          </Button>
          <Button variant="submit" disabled={view.disabled || !view.canSubmit} onClick={submit}>
            {view.busy && <Loader className="size-3.5 shrink-0" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      )}
    </Dialog>
  )
}
