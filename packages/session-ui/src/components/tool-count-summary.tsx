/** @jsxImportSource react */
import { Fragment, useMemo } from "react"
import { useI18n, type UiI18nPluralKey } from "@aicraft/ui/context"
import { AnimatedCountLabel } from "./tool-count-label"

export type CountItem = {
  key: UiI18nPluralKey
  count: number
}

/** The counts that are non-zero, separated the way the locale lists them, with `fallback` when none are. */
export function AnimatedCountList(props: { items: CountItem[]; fallback?: string; class?: string }) {
  const i18n = useI18n()
  const active = useMemo(() => props.items.flatMap((item, index) => (item.count > 0 ? [index] : [])), [props.items])
  const fallback = props.fallback ?? ""
  const showEmpty = active.length === 0 && fallback.length > 0
  return (
    <span data-component="tool-count-summary" className={props.class}>
      <span data-slot="tool-count-summary-empty" data-active={showEmpty ? "true" : "false"}>
        <span data-slot="tool-count-summary-empty-inner">{fallback}</span>
      </span>

      {props.items.map((item, index) => {
        const visible = item.count > 0
        const position = active.indexOf(index)
        return (
          <Fragment key={item.key}>
            <span data-slot="tool-count-summary-prefix" data-active={visible && position > 0 ? "true" : "false"}>
              {i18n.listSeparator(position, active.length)}
            </span>
            <span data-slot="tool-count-summary-item" data-active={visible ? "true" : "false"}>
              <span data-slot="tool-count-summary-item-inner">
                <AnimatedCountLabel plural={item.key} count={Math.max(0, Math.round(item.count))} />
              </span>
            </span>
          </Fragment>
        )
      })}
    </span>
  )
}
