/** @jsxImportSource react */
import { useMemo } from "react"
import { usePlugin } from "@aicraft/aix/gui"
import { updaterAction } from "./action"
import type { UpdaterState } from "@aicraft/aix/gui/updater"
import type definition from "./index"
export default function UpdatesSection(props: { state: () => UpdaterState | undefined; run: () => void }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const releaseNotes = ctx.stores.releaseNotes
  const action = useMemo(() => updaterAction(props.state()), [])
  return (
    <ui.SettingsSection title={ctx.t("section.title")}>
      <ui.SettingsRow
        id="settings-release-notes"
        title={ctx.t("releaseNotes.title")}
        description={ctx.t("releaseNotes.description")}
      >
        <ui.Switch
          label={ctx.t("releaseNotes.title")}
          hideLabel
          checked={releaseNotes.value.enabled}
          onChange={(checked) =>
            releaseNotes.update((draft) => {
              draft.enabled = checked
            })
          }
        />
      </ui.SettingsRow>

      <ui.SettingsRow id="settings-check-updates" title={ctx.t("check.title")} description={ctx.t("check.description")}>
        <ui.Button disabled={!action.run} onClick={() => props.run()}>
          {ctx.t(action.label)}
        </ui.Button>
      </ui.SettingsRow>
    </ui.SettingsSection>
  )
}
