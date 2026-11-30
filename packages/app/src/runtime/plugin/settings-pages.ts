/** @jsxImportSource react */
import { SettingsPage } from "@aicraft/aix/gui"
import { isRootTab } from "@/settings/route"
import { usePluginItems } from "./host"

/** The settings pages plugins contribute. A hook: a host tab must appear once its plugin registers. */
export function useSettingsPages() {
  const items = usePluginItems(SettingsPage)

  // Host tabs win over a plugin page with the same id (see `isPluginTab` in settings/route), so a colliding
  // page is unreachable: it must not list a second navigation row or mount a second panel over the host's.
  const pages = items.filter((item) => !item.value.page && !isRootTab(item.value.id))
  const tabs = new Set(pages.map((item) => item.value.id))
  return {
    items,
    /** Settings pages without a host page, in contribution order. */
    pages,
    /** Their tab values. */
    tabs,
    /** Sections on a host page, or with `section`, the rows placed in that host section. */
    sections: (page: "general" | "servers" | "memory", section?: "general") =>
      items.filter((item) => item.value.page === page && item.value.section === section),
  }
}
