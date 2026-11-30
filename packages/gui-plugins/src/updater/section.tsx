/** @jsxImportSource react */
import { usePlugin } from "@aicraft/aix/gui"
import { updaterAction } from "./action"
import type { UpdaterState } from "@aicraft/aix/gui/updater"
import type definition from "./index"
export default function UpdatesSection(props: { state: () => UpdaterState | undefined; run: () => void }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const releaseNotes = ctx.stores.releaseNotes
  // 更新状态由 main 推送，缺一步的操作按钮要跟着变；冻结首渲染会让这排按钮停在第一次的状态。
  const action = updaterAction(props.state())
  return (
    <ui.SettingsSection title={ctx.t("section.title")}>
      <ui.SettingsRow
        id="settings-release-notes"
        title={<span>{ctx.t("releaseNotes.title")}</span>}
        description={<span>{ctx.t("releaseNotes.description")}</span>}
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

      <ui.SettingsRow
        id="settings-check-updates"
        title={<span>{ctx.t("check.title")}</span>}
        description={<span>{ctx.t("check.description")}</span>}
      >
        <ui.Button disabled={!action.run} onClick={() => props.run()}>
          <span>{ctx.t(action.label)}</span>
        </ui.Button>
      </ui.SettingsRow>
    </ui.SettingsSection>
  )
}
