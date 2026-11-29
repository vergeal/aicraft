/** @jsxImportSource react */
import { useMemo } from "react"
import { useI18n, type UiI18nPluralKey } from "@aicraft/ui/context"
import { AnimatedCountLabel } from "./tool-count-label"
export type CountItem = {
  key: UiI18nPluralKey
  count: number
}
export function AnimatedCountList(props: { items: CountItem[]; fallback?: string; class?: string }) {
  const i18n = useI18n()
  const firstPositive = useMemo(() => props.items.findIndex((item) => item.count > 0), [])
  const active = useMemo(() => props.items.flatMap((item, index) => (item.count > 0 ? [index] : [])), [])
  const fallback = useMemo(() => props.fallback ?? "", [])
  const showEmpty = useMemo(() => firstPositive === -1 && fallback.length > 0, [firstPositive, fallback])
  return (
    <span data-component="tool-count-summary" className={props.class}>
      <span data-slot="tool-count-summary-empty" data-active={showEmpty ? "true" : "false"}>
        <span data-slot="tool-count-summary-empty-inner">{fallback}</span>
      </span>

      {props.items.map((_, index) => {
        const visible = useMemo(() => item().count > 0, [])
        const position = useMemo(() => active.indexOf(index), [active])
        return (
          <>
            <span data-slot="tool-count-summary-prefix" data-active={visible && position > 0 ? "true" : "false"}>
              {i18n.listSeparator(position, active.length)}
            </span>
            <span data-slot="tool-count-summary-item" data-active={visible ? "true" : "false"}>
              <span data-slot="tool-count-summary-item-inner">
                <AnimatedCountLabel plural={item().key} count={Math.max(0, Math.round(item().count))} />
              </span>
            </span>
          </>
        )
      })}
    </span>
  )
}
