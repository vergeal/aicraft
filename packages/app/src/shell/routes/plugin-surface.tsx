/** @jsxImportSource react */
import { useNavigate, useParams } from "react-router"
import { useState } from "react"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { MainSurface } from "@aicraft/aix/gui"
import { useLanguage } from "@/runtime/i18n/language"
import { usePluginHost, usePluginItems } from "@/runtime/plugin/host"
import { findMainSurface, type MainSurfaceEntry } from "@/runtime/plugin/main-surface"
import { Contribution } from "@/runtime/plugin/render"
import { ModulePage } from "@/shell/module-page"
import { PagePanel } from "@/shell/page"

/**
 * One plugin's main surface at `/plugins/<plugin>/<surface>`. The page is the plugin's own content area, and it
 * shows the unavailable page while the plugin loads, cannot render it, or is turned off and no longer contributes it.
 */
export function PluginSurfaceScreen() {
  const params = useParams<{
    plugin: string
    surface: string
  }>()
  const host = usePluginHost()
  const plugin = () => decodeURIComponent(params.plugin ?? "")
  const id = () => decodeURIComponent(params.surface ?? "")
  // Subscribed, not snapshotted: the plugin registers its surface while this page is already mounted, and an
  // empty-dependency memo kept the first render's `undefined` and left the page unavailable forever.
  const surface = findMainSurface(usePluginItems(MainSurface), plugin(), id())
  return surface ? (
    <ModulePage label={surface.value.title} full>
      <Surface entry={surface} />
    </ModulePage>
  ) : host.status(plugin()) === "loading" ? (
    <Loading />
  ) : (
    <Unavailable />
  )
}

/** Renders the contribution once; a throw replaces it with the unavailable page, as `Contribution` records it. */
function Surface(props: { entry: MainSurfaceEntry }) {
  const [failed, setFailed] = useState(false)
  return !failed ? (
    <Contribution plugin={props.entry.plugin} failed={() => setFailed(true)}>
      {() => props.entry.value.render()}
    </Contribution>
  ) : (
    <Unavailable />
  )
}
function Loading() {
  return (
    <PagePanel>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Loader className="text-[var(--color-icon-secondary)]" />
      </div>
    </PagePanel>
  )
}
function Unavailable() {
  const language = useLanguage()
  const navigate = useNavigate()
  return (
    <PagePanel>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
        <span className="flex size-10 items-center justify-center rounded-[var(--radius-card)] bg-v2-background-bg-layer-02 text-v2-text-text-faint">
          <Icon name="rail-compass" />
        </span>
        <p className="text-[13px] leading-5 font-medium">{language.t("replica.surface.unavailable.title")}</p>
        <p className="max-w-80 text-[12px] leading-[var(--line-height-base)] text-v2-text-text-muted">
          {language.t("replica.surface.unavailable.description")}
        </p>
        <Button size="small" variant="neutral" onClick={() => navigate("/")}>
          {language.t("replica.surface.unavailable.action")}
        </Button>
      </div>
    </PagePanel>
  )
}
