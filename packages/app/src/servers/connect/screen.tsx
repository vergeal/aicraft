/** @jsxImportSource react */
import { Suspense, lazy } from "react"
import { Button } from "@aicraft/ui/button"
import { TextInput } from "@aicraft/ui/text-input"
import { ChanghongLogo } from "@aicraft/ui/changhong-logo"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { cameraHint, createCameraAvailability } from "./camera"
import { createServerConnectController } from "./controller"
import { ConnectMethodSwitch } from "./method"
const PairingScanner = lazy(() =>
  import("./scanner").then((module) => ({
    default: module.PairingScanner,
  })),
)
export function ConnectServerScreen(
  props: {
    url?: string
  } = {},
) {
  const language = useLanguage()
  const platform = usePlatform()
  const camera = createCameraAvailability()
  // Read once: the screen leaves when the server it signs in to answers, so its address does not change while it shows.
  const form = createServerConnectController({
    surface: "screen",
    target: {
      kind: "connect",
      url: props.url,
    },
  })
  const view = form.view
  return (
    <main data-component="connect-server" aria-labelledby="server-connect-title">
      <div className="server-connect-content">
        <div className="server-connect-brand">
          <ChanghongLogo sweep />
        </div>
        <header>
          <h1 id="server-connect-title">{language.t("server.connect.title")}</h1>
          <p>
            {language.t(
              view().draft.method === "link" ? "server.connect.description.pairing" : "server.connect.description",
            )}
          </p>
        </header>
        {!view().scanning ? (
          <>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                form.dispatch({
                  type: "submitted",
                })
              }}
            >
              {view().draft.method === "password" ? (
                <>
                  <div className="server-connect-field">
                    <label htmlFor="server-connect-url">{language.t("dialog.server.add.url")}</label>
                    <TextInput
                      id="server-connect-url"
                      name="server"
                      dir="ltr"
                      type="text"
                      inputMode="url"
                      autoComplete="url"
                      autocapitalize="off"
                      spellCheck={false}
                      required
                      appearance="large"
                      placeholder={language.t("dialog.server.add.placeholder")}
                      value={view().draft.url}
                      disabled={view().disabled}
                      aria-describedby={view().error ? "server-connect-error" : undefined}
                      onInput={(event) =>
                        form.dispatch({
                          type: "field.changed",
                          field: "url",
                          value: event.currentTarget.value,
                        })
                      }
                    />
                  </div>
                  <div className="server-connect-field">
                    <label htmlFor="server-connect-password">{language.t("dialog.server.add.password")}</label>
                    <TextInput
                      id="server-connect-password"
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      appearance="large"
                      value={view().draft.password}
                      disabled={view().disabled}
                      aria-describedby="server-connect-password-hint"
                      onInput={(event) =>
                        form.dispatch({
                          type: "field.changed",
                          field: "password",
                          value: event.currentTarget.value,
                        })
                      }
                    />
                    <p id="server-connect-password-hint" className="server-connect-hint">
                      {language.t("server.connect.password.hint")}
                    </p>
                  </div>
                </>
              ) : (
                <div className="server-connect-field">
                  <label htmlFor="server-connect-link">{language.t("server.connect.link")}</label>
                  <TextInput
                    id="server-connect-link"
                    name="link"
                    dir="ltr"
                    type="text"
                    inputMode="url"
                    autocapitalize="off"
                    spellCheck={false}
                    required
                    appearance="large"
                    placeholder={language.t("server.connect.link.placeholder")}
                    value={view().draft.link}
                    disabled={view().disabled}
                    aria-describedby={view().error ? "server-connect-error" : undefined}
                    onInput={(event) =>
                      form.dispatch({
                        type: "field.changed",
                        field: "link",
                        value: event.currentTarget.value,
                      })
                    }
                  />
                </div>
              )}
              {view().error && (
                <p id="server-connect-error" className="server-connect-error" role="alert">
                  {view().error}
                </p>
              )}
              <Button type="submit" variant="contrast" size="large" disabled={!view().canSubmit}>
                {language.t(view().busy ? "dialog.server.add.checking" : "server.connect.button")}
              </Button>
            </form>
            {view().draft.method === "link" &&
              platform.platform === "web" &&
              (camera.available.latest || camera.available.loading ? (
                <Button
                  variant="neutral"
                  size="large"
                  disabled={view().disabled || !camera.available.latest}
                  onClick={() =>
                    form.dispatch({
                      type: "scan.started",
                    })
                  }
                >
                  {language.t("server.connect.scan")}
                </Button>
              ) : (
                <p>{language.t(cameraHint())}</p>
              ))}
            <ConnectMethodSwitch
              method={view().draft.method}
              disabled={view().disabled}
              onChange={(method) =>
                form.dispatch({
                  type: "method.changed",
                  method,
                })
              }
            />
            {view().draft.method === "link" && (
              <footer>
                <p>{language.t("server.connect.pair.link")}</p>
                <code dir="ltr">aicraft pair</code>
              </footer>
            )}
          </>
        ) : (
          <Suspense fallback={<p role="status">{language.t("server.connect.camera.starting")}</p>}>
            <PairingScanner
              redeem={form.redeem}
              onCancel={() => {
                form.dispatch({
                  type: "scan.cancelled",
                })
                void camera.refetch()
              }}
              onScan={(link) =>
                form.dispatch({
                  type: "scan.completed",
                  link,
                })
              }
            />
          </Suspense>
        )}
      </div>
    </main>
  )
}
