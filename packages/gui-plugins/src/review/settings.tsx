import { usePlugin } from "@aicraft/aix/gui"
import type Review from "./index"

/** The narrow-screen diff wrap row of the host's General settings section. */
export default function WrapLinesRow() {
  const ctx = usePlugin<typeof Review>()

  // The toggle drives the narrow-screen diff viewer, which the desktop app never shows; hiding it here keeps a
  // mobile-only preference out of the desktop General section.
  if (!ctx.layout.narrow()) return null
  const ui = ctx.ui
  const mobileDiff = ctx.stores.mobileDiff

  return (
    <ui.SettingsRow
      id="settings-mobile-diff-wrap"
      title={<span>{ctx.t("settings.wrapLines.title")}</span>}
      description={<span>{ctx.t("settings.wrapLines.description")}</span>}
    >
      <ui.Switch
        label={ctx.t("settings.wrapLines.title")}
        hideLabel
        checked={mobileDiff.value.wrap}
        onChange={(checked) =>
          mobileDiff.update((draft) => {
            draft.wrap = checked
          })
        }
      />
    </ui.SettingsRow>
  )
}
