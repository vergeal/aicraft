/** @jsxImportSource react */
import type { TitlebarItem } from "@aicraft/aix/gui"
import { TitlebarItems } from "./titlebar-items"
const catalogs = import.meta.glob<{
  default: Record<string, string>
}>("../../../../gui-plugins/src/updater/i18n/*.ts", {
  eager: true,
})
const rtl = new Set(["ar", "dv", "fa", "he", "ur"])
const locales = Object.entries(catalogs)
  .map(([file, module]) => ({
    locale: file.split("/").pop()!.replace(".ts", ""),
    label: module.default["status.label"]!,
  }))
  .sort((a, b) => a.locale.localeCompare(b.locale))
const items = (label: string) => {
  const item: TitlebarItem = {
    id: "update",
    label,
    run: () => {},
  }
  return {
    ids: [item.id],
    item: (id: string) => (id === item.id ? item : undefined),
  }
}
export default {
  title: "App/Titlebar/Items",
  id: "app-titlebar-items",
  component: TitlebarItems,
}

/** The update pill in every updater locale; hover or focus a pill to expand its label. */
export const UpdateLabels = {
  render: () => (
    <div className="flex flex-col gap-1 bg-v2-background-bg-base p-4">
      {locales.map((entry) => (
        <div data-locale={entry.locale} dir={rtl.has(entry.locale) ? "rtl" : "ltr"} className="flex items-center gap-4">
          <span className="w-10 shrink-0 font-mono text-[11px] text-v2-text-text-weak">{entry.locale}</span>
          <div
            data-slot="story-horizontal"
            className="flex h-10 w-[320px] shrink-0 items-center justify-end rounded-md bg-v2-background-bg-deep/60"
          >
            <div className="relative z-20 flex shrink-0 items-center justify-end overflow-visible">
              <TitlebarItems items={items(entry.label)} />
            </div>
          </div>
          <div
            data-slot="story-vertical"
            className="flex w-[220px] shrink-0 flex-col rounded-md bg-v2-background-bg-deep/60 p-2"
          >
            <TitlebarItems items={items(entry.label)} vertical />
          </div>
        </div>
      ))}
    </div>
  ),
}
