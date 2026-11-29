/** @jsxImportSource react */
import { Tabs } from "@aicraft/ui/tabs"
import { useSettingsSurface } from "@/settings/surface"
import { Contribution } from "./render"

/** One settings panel per plugin page; the tab value is the SettingsPage id. */
export function PluginSettingsPages() {
  const surface = useSettingsSurface()
  return surface.plugins.pages().map((item) => (
    <Tabs.Content value={item.value.id} className="settings-panel" data-scrollable>
      <Contribution plugin={item.plugin}>
        {() =>
          item.value.render({
            get target() {
              const view = surface.view()
              return view.tab === item.value.id ? view.target : undefined
            },
          })
        }
      </Contribution>
    </Tabs.Content>
  ))
}

/**
 * Plugin sections on a host settings page, in contribution order; with `section`, the plugin rows placed in
 * that host section, rendered where the host lists them.
 */
export function PluginSettingsSections(props: { page: "general" | "servers" | "memory"; section?: "general" }) {
  const surface = useSettingsSurface()
  return surface.plugins.sections(props.page, props.section).map((item) => (
    <Contribution plugin={item.plugin}>
      {() =>
        item.value.render({
          get target() {
            return surface.view().target
          },
        })
      }
    </Contribution>
  ))
}
