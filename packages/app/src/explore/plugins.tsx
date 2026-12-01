/** @jsxImportSource react */
import type { PluginInfo } from "@aicraft/client"
import type { SkillInfo } from "@aicraft/client/promise"
import type { Catalog } from "@aicraft/schema/catalog"
import { Button } from "@aicraft/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { Progress } from "@aicraft/ui/progress"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Icon } from "@aicraft/ui/icon"
import { useReducer } from "react"
import { pluginLabel } from "@/providers/catalog/plugin"
import { useServerSDK } from "@/runtime/server/client"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import { ExternalLink } from "@/runtime/platform/external-link"
import { usePlatform } from "@/runtime/platform/platform"
import type { CatalogPlugin } from "./catalog"
import "./explore.css"
import "@/settings/settings.css"

const featureLabels = {
  server: "explore.plugins.feature.server",
  tui: "explore.plugins.feature.tui",
  rpc: "explore.plugins.feature.rpc",
  gui: "explore.plugins.feature.gui",
} as const

const featureKeys: Array<keyof typeof featureLabels> = ["server", "tui", "rpc", "gui"]

const featuresOf = (plugin: PluginInfo) => featureKeys.filter((key) => plugin.features[key])

/** The interpreter environment a plugin's manifest declares, as the host reports it. */
const runtimeLabels = {
  ready: "explore.plugins.runtime.ready",
  preparing: "explore.plugins.runtime.preparing",
  failed: "explore.plugins.runtime.failed",
} as const

/** What a preparing environment is doing right now. A ready or failed one has no step to name. */
const phaseLabels = {
  runtime: "explore.plugins.runtime.phase.runtime",
  dependencies: "explore.plugins.runtime.phase.dependencies",
} as const

export const categoryLabels = {
  automation: "explore.plugins.category.automation",
  productivity: "explore.plugins.category.productivity",
  design: "explore.plugins.category.design",
  "developer-tools": "explore.plugins.category.developer-tools",
  data: "explore.plugins.category.data",
} as const satisfies Record<Catalog.Category, string>

const sourceDetail = (plugin: PluginInfo) => {
  if (plugin.source.type === "package") return plugin.source.target

  if (plugin.source.type === "local") return plugin.source.path

  return undefined
}

/** The installed plugin's own page: its state, what it contributes, and the actions on it. */
export function InstalledPluginDetail(props: {
  plugin: PluginInfo
  /** Every known skill; the ones carrying this plugin's id are what the plugin contributes at runtime. */
  skills?: readonly SkillInfo[]
  onUninstall?: () => void
  onRetry?: () => Promise<void>
  onRuntimeRetry?: () => Promise<void>
}) {
  const language = useLanguage()
  const failure = props.plugin.state.status === "failed" ? props.plugin.state : undefined
  const runtimeFailure = props.plugin.runtime?.status === "failed" ? props.plugin.runtime : undefined

  // The runtime list is the source of truth (a plugin may register skills its manifest never declares); the
  // manifest's own skills stand in while the plugin has not registered any, such as after a failed load.
  const contributedSkills = (): ReadonlyArray<{
    id: string
    name: string
    description?: string
  }> => {
    const runtime = props.plugin.id ? (props.skills ?? []).filter((skill) => skill.plugin === props.plugin.id) : []

    if (runtime.length > 0) return runtime

    return props.plugin.display?.skills ?? []
  }

  return (
    <div className="explore-detail">
      <dl className="explore-catalog-facts">
        {props.plugin.id && !props.plugin.display && (
          <div>
            <dt>{language.t("explore.plugins.detail.id")}</dt>
            <dd>
              <code dir="ltr">{props.plugin.id && !props.plugin.display}</code>
            </dd>
          </div>
        )}
        {sourceDetail(props.plugin) && (
          <div>
            <dt>{language.t("explore.plugins.discover.repository")}</dt>
            <dd>
              <span dir="ltr" title={sourceDetail(props.plugin)}>
                {sourceDetail(props.plugin)}
              </span>
            </dd>
          </div>
        )}
        {!props.plugin.display && featuresOf(props.plugin).length > 0 && (
          <div>
            <dt>{language.t("explore.plugins.detail.features")}</dt>
            <dd>
              {featuresOf(props.plugin).map((feature) => (
                <span className="explore-catalog-feature">{language.t(featureLabels[feature])}</span>
              ))}
            </dd>
          </div>
        )}
        {props.plugin.runtime && (
          <div>
            <dt>{language.t("explore.plugins.detail.runtime")}</dt>
            <dd>
              {props.plugin.runtime.status === "preparing" && props.plugin.runtime.phase
                ? language.t(phaseLabels[props.plugin.runtime.phase])
                : language.t(runtimeLabels[props.plugin.runtime.status])}
            </dd>
          </div>
        )}
      </dl>

      {props.plugin.display?.description && (
        <p className="explore-catalog-about">{props.plugin.display?.description}</p>
      )}

      {!!contributedSkills().length && (
        <section className="explore-catalog-section">
          <h2 className="explore-catalog-section-title">
            {language.t("explore.plugins.detail.skills")}
            <span className="explore-catalog-section-count">{contributedSkills().length}</span>
          </h2>
          <ul className="explore-catalog-list">
            {contributedSkills().map((skill) => (
              <li className="explore-catalog-list-row explore-catalog-skill">
                <span className="explore-catalog-list-icon">
                  <Icon name="post-skill" />
                </span>
                <span className="explore-catalog-skill-copy">
                  <span className="explore-catalog-list-name">{skill.name}</span>
                  <span className="explore-catalog-skill-description">{skill.description}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!!props.plugin.display?.tools?.length && (
        <section className="explore-catalog-section">
          <h2 className="explore-catalog-section-title">
            {language.t("explore.plugins.detail.tools")}
            <span className="explore-catalog-section-count">{props.plugin.display?.tools?.length}</span>
          </h2>
          <ul className="explore-catalog-list">
            {(props.plugin.display?.tools).map((tool) => (
              <li className="explore-catalog-list-row">
                <span className="explore-catalog-list-icon">
                  <Icon name="outline-pair" />
                </span>
                <code className="explore-catalog-list-name" dir="ltr">
                  {tool}
                </code>
              </li>
            ))}
          </ul>
        </section>
      )}

      {failure && <PluginFailure error={failure.error} reference={failure.ref} reason={failure.reason} />}

      {runtimeFailure && (
        <>
          <p className="explore-catalog-about">{language.t("explore.plugins.runtime.failedHint")}</p>
          <PluginFailure
            error={runtimeFailure.error ?? language.t("explore.plugins.runtime.retryFailed")}
            reference={runtimeFailure.ref}
          />
        </>
      )}

      {runtimeFailure && props.plugin.id && (
        <PluginRuntimeRetry retry={() => props.onRuntimeRetry?.() ?? Promise.resolve()} />
      )}

      {!!failure && props.plugin.source.type !== "builtin" && !!props.plugin.id && (
        <PluginRetry retry={() => props.onRetry?.() ?? Promise.resolve()} />
      )}

      <div className="module-card-foot">
        {props.plugin.source.type !== "builtin" && (
          <Button size="small" variant="ghost-danger" icon="trash" onClick={() => props.onUninstall?.()}>
            {language.t("explore.plugins.uninstall")}
          </Button>
        )}
      </div>
    </div>
  )
}

/** A published plugin's own page: what it is and the install action. */
export function CatalogPluginDetail(props: { entry: CatalogPlugin; onInstall?: () => void }) {
  const language = useLanguage()
  const versions = props.entry.versions?.length ? props.entry.versions : undefined

  return (
    <div className="explore-detail">
      <p className="explore-catalog-about">{props.entry.details ?? props.entry.description}</p>

      <dl className="explore-catalog-facts">
        {versions && (
          <div>
            <dt>{language.t("explore.plugins.facts.version")}</dt>
            <dd>
              <span dir="ltr">v{versions[0]!.version}</span>
              {versions.length > 1 && (
                <span className="explore-catalog-version-count">
                  {" · "}
                  {language.t("explore.plugins.discover.version.count", {
                    count: versions.length,
                  })}
                </span>
              )}
            </dd>
          </div>
        )}
        <div>
          <dt>
            {language.t(
              props.entry.integrated
                ? "explore.plugins.discover.integration"
                : props.entry.bundle
                  ? "explore.plugins.discover.local"
                  : "explore.plugins.discover.package",
            )}
          </dt>
          <dd>
            {props.entry.integrated ? (
              language.t("explore.plugins.install.integrated")
            ) : (
              <code dir="ltr">
                {props.entry.bundle ? `~/.distribution/plugins/${props.entry.id}` : props.entry.package}
              </code>
            )}
          </dd>
        </div>
        {props.entry.repository && (
          <div>
            <dt>{language.t("explore.plugins.discover.repository")}</dt>
            <dd>
              <ExternalLink href={props.entry.repository}>{props.entry.repository}</ExternalLink>
            </dd>
          </div>
        )}
      </dl>

      <p className="explore-note">
        {language.t(
          props.entry.integrated
            ? "explore.plugins.install.integrated.note"
            : props.entry.bundle
              ? "explore.plugins.install.bundle.note"
              : "explore.plugins.install.manual",
        )}
      </p>

      <div className="module-card-foot">
        <Button variant="contrast" size="small" icon="plus" onClick={() => props.onInstall?.()}>
          {language.t("explore.plugins.install")}
        </Button>
      </div>
    </div>
  )
}

/**
 * Why a plugin failed to load. The summary comes from the structured `reason` when the server sends one, so the app
 * never shows English written by the server; the full error stays folded and scrolls inside a bounded box. The
 * reference and the log export are what a bug report needs.
 */
function PluginFailure(props: {
  error: string
  reference?: string
  reason?: Extract<
    PluginInfo["state"],
    {
      status: "failed"
    }
  >["reason"]
}) {
  const language = useLanguage()
  const platform = usePlatform()
  const [state, setState] = useReducer(exportErrorReducer, { exportError: "" })

  const summary = () => {
    const reason = props.reason

    if (reason?.kind === "transform-failed")
      return language.t("explore.plugins.error.reason.transformFailed", {
        state: reason.state,
      })

    if (reason?.kind === "activation-timeout")
      return language.t("explore.plugins.error.reason.activationTimeout", {
        seconds: reason.seconds,
      })

    if (reason?.kind === "load-timeout")
      return language.t("explore.plugins.error.reason.loadTimeout", {
        seconds: reason.seconds,
      })

    if (reason?.kind === "load-failed") return language.t("explore.plugins.error.reason.loadFailed")

    // A stack starts with the message; an untranslated server error is a single fixed sentence.
    return (
      props.error
        .split("\n")
        .find((line) => line.trim().length > 0)
        ?.trim() || props.error
    )
  }

  const copyReference = async () => {
    if (!props.reference) return

    try {
      await (platform.writeClipboardText?.(props.reference) ?? navigator.clipboard.writeText(props.reference))
      showToast({
        variant: "success",
        title: language.t("explore.plugins.error.copied"),
      })
    } catch {
      showToast({
        variant: "error",
        title: language.t("settings.skills.copyFailed"),
      })
    }
  }

  const exportLogs = async () => {
    if (!platform.exportDebugLogs) return
    setState({ type: "cleared" })

    try {
      const exported = await platform.exportDebugLogs()
      showToast({
        variant: "success",
        title: language.t("explore.plugins.error.exportLogs.success"),
      })
      await platform.revealPath?.(exported)
    } catch (error) {
      console.error("plugin log export failed", error)
      const message = error instanceof Error ? error.message : String(error)
      setState({ type: "failed", message: message || language.t("explore.plugins.error.exportLogs.failed") })
    }
  }

  return (
    <div className="explore-plugin-error">
      <p className="explore-plugin-error-summary" role="alert">
        {summary()}
      </p>

      {props.error.trim() !== summary() && (
        <details className="explore-plugin-error-details">
          <summary>{language.t("explore.plugins.error.details")}</summary>
          <pre className="explore-plugin-error-pre" dir="ltr">
            {props.error}
          </pre>
        </details>
      )}

      {props.reference && (
        <div className="explore-plugin-error-row">
          <code className="explore-plugin-error-ref" dir="ltr">
            {props.reference}
          </code>
          <Button size="small" variant="ghost-muted" onClick={() => void copyReference()}>
            {language.t("explore.plugins.error.copyRef")}
          </Button>
        </div>
      )}

      {platform.exportDebugLogs && (
        <>
          <div>
            <Button size="small" variant="ghost-muted" onClick={() => void exportLogs()}>
              {language.t("explore.plugins.error.exportLogs")}
            </Button>
          </div>
          {state.exportError && (
            <p className="explore-plugin-error-export" role="alert">
              {state.exportError}
            </p>
          )}
        </>
      )}
    </div>
  )
}

/**
 * Retries a failed plugin through the server's reload endpoint. The endpoint clears the target's load backoff and
 * asks the supervisor to activate again, so this button is the manual recovery path when the backoff is still open.
 */
function PluginRetry(props: { retry: () => Promise<void> }) {
  const language = useLanguage()
  const [state, setState] = useReducer(retryReducer, { busy: false, error: "" })

  const retry = async () => {
    if (state.busy) return
    setState({ type: "started" })

    try {
      await props.retry()
      setState({ type: "succeeded" })
    } catch (error) {
      console.error("plugin reload failed", error)
      const message = error instanceof Error ? error.message : String(error)
      setState({ type: "failed", message: message || language.t("explore.plugins.error.retryFailed") })
    }
  }

  return (
    <div className="explore-plugin-retry">
      <Button
        size="small"
        variant={state.busy ? "loading" : "neutral"}
        disabled={state.busy}
        onClick={() => void retry()}
      >
        {language.t(state.busy ? "explore.plugins.error.retrying" : "explore.plugins.error.retry")}
      </Button>
      {state.error && (
        <p className="explore-plugin-error-export" role="alert">
          {state.error}
        </p>
      )}
    </div>
  )
}

/**
 * Prepares a plugin's interpreter environment again after it failed, without reloading the plugin itself. The server
 * replies as soon as preparation starts; the status change arrives through the plugin inventory like any other.
 */
function PluginRuntimeRetry(props: { retry: () => Promise<void> }) {
  const language = useLanguage()
  const [state, setState] = useReducer(retryReducer, { busy: false, error: "" })

  const retry = async () => {
    if (state.busy) return
    setState({ type: "started" })

    try {
      await props.retry()
      setState({ type: "succeeded" })
    } catch (error) {
      console.error("plugin runtime retry failed", error)
      const message = error instanceof Error ? error.message : String(error)
      setState({ type: "failed", message: message || language.t("explore.plugins.runtime.retryFailed") })
    }
  }

  return (
    <div className="explore-plugin-retry">
      <Button
        size="small"
        variant={state.busy ? "loading" : "neutral"}
        disabled={state.busy}
        onClick={() => void retry()}
      >
        {language.t(state.busy ? "explore.plugins.runtime.retrying" : "explore.plugins.runtime.retry")}
      </Button>
      {state.error && (
        <p className="explore-plugin-error-export" role="alert">
          {state.error}
        </p>
      )}
    </div>
  )
}

/** Confirms before removing an installed plugin, because its tools and skills disappear with it. */
export function UninstallPluginDialog(props: { plugin: PluginInfo; onUninstalled?: () => void }) {
  const language = useLanguage()
  const dialog = useDialog()
  const server = useServerSDK()
  const [state, setState] = useReducer(retryReducer, { busy: false, error: "" })
  const name = () => pluginLabel(props.plugin)

  const submit = async () => {
    if (state.busy) return

    // A plugin that never loaded may have reported no id. Fail visibly instead of leaving the button inert.
    if (!props.plugin.id) {
      setState({ type: "failed", message: language.t("explore.plugins.uninstall.unknownId") })

      return
    }

    setState({ type: "started" })

    try {
      await server.api.experimental.plugin.uninstall({
        id: props.plugin.id,
      })
      dialog.close()
      props.onUninstalled?.()
      showToast({
        variant: "success",
        title: language.t("explore.plugins.uninstall.success", {
          name: name(),
        }),
      })
    } catch (error) {
      console.error("plugin uninstall failed", error)
      // The server's message names the real cause, so show it instead of a generic retry hint.
      const message = error instanceof Error ? error.message : String(error)
      setState({
        type: "failed",
        message: unsupportedRoute(message)
          ? language.t("explore.plugins.unsupported")
          : message || language.t("explore.plugins.uninstall.failed"),
      })
    }
  }

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup
          title={language.t("explore.plugins.uninstall.title")}
          description={language.t("explore.plugins.uninstall.description", {
            name: name(),
          })}
        />
      </DialogHeader>

      <DialogBody flush className="explore-install-body">
        {state.busy && <Progress aria-label={language.t("explore.plugins.uninstall.installing")} />}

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
        <Button variant="ghost-danger" disabled={state.busy} aria-busy={state.busy} onClick={() => void submit()}>
          {language.t("explore.plugins.uninstall")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** A server built before this feature answers 404 for the route, which the user fixes by updating it. */
function unsupportedRoute(message: string) {
  return /\b404\b|not found/i.test(message)
}

/** The export button reports one failure at a time; a new attempt clears it. */
function exportErrorReducer(state: { exportError: string }, event: { type: "cleared" } | { type: "failed"; message: string }) {
  return { exportError: event.type === "cleared" ? "" : event.message }
}

/** A retry is busy until it answers, and its failure replaces the reason it last showed. */
function retryReducer(
  state: { busy: boolean; error: string },
  event: { type: "started" } | { type: "succeeded" } | { type: "failed"; message: string },
) {
  if (event.type === "started") return { busy: true, error: "" }

  if (event.type === "succeeded") return { busy: false, error: "" }

  return { busy: false, error: event.message }
}
