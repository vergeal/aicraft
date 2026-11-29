/** @jsxImportSource react */
import { useI18n } from "@aicraft/ui/context/i18n"
import { Icon } from "@aicraft/ui/icon"
/** The Sources panel's title in its side-panel tab: "Sources · 87". */
export function SourcesTitle(props: { count: number }) {
  const i18n = useI18n()
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <Icon name="globe" className="shrink-0" />
      <span className="truncate">{i18n.t("ui.sources.title")}</span>
      {props.count > 0 && (
        <>
          <span className="shrink-0 text-v2-text-text-faint" aria-hidden="true">
            ·
          </span>
          <span className="shrink-0 tabular-nums text-v2-text-text-faint">{props.count}</span>
        </>
      )}
    </div>
  )
}
