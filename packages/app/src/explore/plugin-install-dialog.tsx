/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { PluginGlyph } from "@/explore/plugin-icon"
import type { CatalogPlugin } from "@/explore/catalog"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { Progress } from "@aicraft/ui/progress"
import { TextInput } from "@aicraft/ui/text-input"
import { useReducer } from "react"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { showToast } from "@/shell/notifications/toast"

/**
 * One-step plugin installation. A catalog entry arrives with its package; a manual install asks for one field.
 * Submitting writes the package into the shared config, and the server installs and loads it from there.
 *
 * An `integrated` entry ships inside the app, so its config entry enables code that is already present: the dialog
 * says so instead of naming a package, and the success message reports the plugin as enabled.
 */
export function PluginInstallDialog(props: {
  package?: string
  name?: string
  integrated?: boolean
  /** A `.aix` bundle: the host unpacks the file itself, so there is no package to write into the config. */
  bundle?: {
    file: string
    format: "aix"
  }
  /** Plugin id a bundle install targets. */
  id?: string
  /** The catalog entry a bundle install renders. */
  entry?: CatalogPlugin
  /** Every version the local discover directory has for this entry, newest first. */
  versions?: readonly {
    version: string
    file: string
  }[]
  onInstalled?: () => void
}) {
  const language = useLanguage()
  const dialog = useDialog()
  const server = useServerSDK()
  const [state, setState] = useReducer(formReducer, { package: "", busy: false, error: "" })
  if (props.bundle && props.entry)
    return <BundleInstallDialog entry={props.entry} versions={props.versions} onInstalled={props.onInstalled} />
  const target = () => (props.package ?? state.package ?? "").trim()
  const submit = async () => {
    if (state.busy) return
    if (!target()) return setState({ type: "failed", message: language.t("explore.plugins.install.required") })
    setState({ type: "started" })
    try {
      await server.api.experimental.config.update({
        plugins: [target()],
      })
      dialog.close()
      props.onInstalled?.()
      showToast({
        variant: "success",
        title: language.t(props.integrated ? "explore.plugins.enabled" : "explore.plugins.install.success", {
          name: props.name ?? target(),
        }),
      })
    } catch (error) {
      setState({ type: "failed", message: error instanceof Error ? error.message : String(error) })
    }
  }
  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup
          title={language.t(props.integrated ? "explore.plugins.enable.title" : "explore.plugins.install.title")}
          description={language.t(
            props.integrated ? "explore.plugins.enable.description" : "explore.plugins.install.description",
          )}
        />
      </DialogHeader>

      <DialogBody flush className="explore-install-body">
        {props.package ? (
          <div className="explore-install-target">
            <span className="explore-install-target-name">{props.name ?? props.package}</span>
            {!props.integrated ? (
              <span className="explore-install-target-package" dir="ltr">
                {props.package}
              </span>
            ) : (
              <span className="explore-install-target-package">{language.t("explore.plugins.install.integrated")}</span>
            )}
          </div>
        ) : (
          <label className="explore-field">
            <span className="explore-field-label">{language.t("explore.plugins.install.package")}</span>
            <TextInput
              autoFocus
              appearance="large"
              value={state.package}
              placeholder={language.t("explore.plugins.install.package.placeholder")}
              aria-label={language.t("explore.plugins.install.package")}
              autoComplete="off"
              spellCheck={false}
              onInput={(event) => setState({ type: "package", package: event.currentTarget.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter") void submit()
              }}
            />
          </label>
        )}

        <p className="explore-install-text">
          {language.t(props.integrated ? "explore.plugins.enable.watching" : "explore.plugins.install.watching")}
        </p>

        {state.error && (
          <p className="explore-form-error" role="alert">
            {state.error}
          </p>
        )}
      </DialogBody>

      <DialogFooter>
        <Button variant="neutral" disabled={state.busy} onClick={() => dialog.close()}>
          {language.t("explore.plugins.install.cancel")}
        </Button>
        <Button variant="submit" disabled={state.busy} aria-busy={state.busy} onClick={() => void submit()}>
          {language.t(props.integrated ? "explore.plugins.enable.submit" : "explore.plugins.install.submit")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** One button: the server finds the bundle, verifies it and unpacks it. Nothing for the user to configure. */
function BundleInstallDialog(props: {
  entry: CatalogPlugin
  versions?: readonly {
    version: string
    file: string
  }[]
  onInstalled?: () => void
}) {
  const language = useLanguage()
  const dialog = useDialog()
  const server = useServerSDK()
  const [state, setState] = useReducer(formReducer, {
    version: props.entry.version ?? props.versions?.[0]?.version ?? "",
    busy: false,
    error: "",
  })
  const submit = async () => {
    if (state.busy) return
    setState({ type: "started" })
    try {
      await server.api.experimental.plugin.bundle({
        id: props.entry.id,
        version: state.version || undefined,
      })
      dialog.close()
      props.onInstalled?.()
      showToast({
        variant: "success",
        title: language.t("explore.plugins.bundle.success", {
          name: props.entry.name,
        }),
      })

      // The interpreter environment lives in the server, so installing is done before it is ready; say that instead of
      // holding the dialog open for a download.
      if (props.entry.runtime)
        showToast({
          variant: "default",
          title: language.t("explore.plugins.runtime.preparingToast", {
            name: props.entry.name,
          }),
        })
    } catch (error) {
      // The server's message names the real cause; keep the console line for a bug report.
      console.error("plugin install failed", error)
      const message = error instanceof Error ? error.message : String(error)
      setState({
        type: "failed",
        message: unsupported(message)
          ? language.t("explore.plugins.unsupported")
          : message || language.t("explore.plugins.bundle.failed"),
      })
    }
  }
  const skills = () => props.entry.skills?.map((skill) => skill.name).join("、") ?? ""
  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup title={language.t("explore.plugins.install.title")} />
      </DialogHeader>

      <DialogBody flush className="explore-install-body">
        {state.busy && <Progress indeterminate aria-label={language.t("explore.plugins.bundle.installing")} />}

        <div className="explore-install-head">
          <span className="explore-install-head-icon">
            <PluginGlyph icon={props.entry.icon} size={24} />
          </span>
          <div className="explore-install-head-text">
            <span className="explore-install-target-name">{props.entry.name}</span>
            <span className="explore-install-target-package">
              {props.entry.version ? `v${props.entry.version}` : props.entry.id}
            </span>
          </div>
        </div>

        <p className="explore-install-text">{props.entry.description}</p>

        <dl className="explore-install-facts">
          {state.version && (
            <div>
              <dt>{language.t("explore.plugins.facts.version")}</dt>
              <dd>
                {props.versions && props.versions.length > 1 ? (
                  <span className="explore-version-options">
                    {props.versions.map((item) => (
                      <button
                        type="button"
                        className="explore-version-option"
                        data-selected={item.version === state.version ? "" : undefined}
                        onClick={() => setState({ type: "version", version: item.version })}
                      >
                        v{item.version}
                      </button>
                    ))}
                  </span>
                ) : (
                  <span>v{state.version}</span>
                )}
              </dd>
            </div>
          )}
          {props.entry.tools?.length && (
            <div>
              <dt>{language.t("explore.plugins.facts.tools")}</dt>
              <dd dir="ltr">{props.entry.tools?.join("、")}</dd>
            </div>
          )}
          {skills() && (
            <div>
              <dt>{language.t("explore.plugins.facts.skills")}</dt>
              <dd>{skills()}</dd>
            </div>
          )}
        </dl>

        {state.error && (
          <p className="explore-form-error" role="alert">
            {state.error}
          </p>
        )}
      </DialogBody>

      <DialogFooter>
        <Button variant="neutral" disabled={state.busy} onClick={() => dialog.close()}>
          {language.t("explore.plugins.install.cancel")}
        </Button>
        <Button variant="submit" disabled={state.busy} aria-busy={state.busy} onClick={() => void submit()}>
          {language.t(state.busy ? "explore.plugins.bundle.installing" : "explore.plugins.bundle.install")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** A server built before this feature answers 404 for the route, which the user fixes by updating it. */
function unsupported(message: string) {
  return /\b404\b|not found/i.test(message)
}

/**
 * A dialog form: the field the user types into, plus the busy/error pair a submission moves together.
 * One reducer keeps "start" and "fail" from writing two pieces of state separately.
 */
type FormState = { package?: string; version?: string; busy: boolean; error: string }
type FormEvent =
  | { type: "package"; package: string }
  | { type: "version"; version: string }
  | { type: "started" }
  | { type: "succeeded" }
  | { type: "failed"; message: string }

function formReducer(state: FormState, event: FormEvent): FormState {
  switch (event.type) {
    case "package":
      return { ...state, package: event.package }
    case "version":
      return { ...state, version: event.version }
    case "started":
      return { ...state, busy: true, error: "" }
    case "succeeded":
      return { ...state, busy: false, error: "" }
    case "failed":
      return { ...state, busy: false, error: event.message }
  }
}
