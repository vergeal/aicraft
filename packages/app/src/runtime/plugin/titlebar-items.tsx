/** @jsxImportSource react */
import { clsx } from "clsx"
import { syncSpinPhase } from "@aicraft/ui/hooks"
import { Icon } from "@aicraft/ui/icon"
import { TitlebarItem } from "@aicraft/aix/gui"
import { usePluginItems } from "./host"
import "./titlebar-items.css"
/** TitlebarItem contributions shown in the titlebar. */
export function useTitlebarItems() {
  // 订阅注册表而不是读一次快照：插件在首次渲染之后才注册贡献，冻结首轮会把它们全部漏掉。
  const items = usePluginItems(TitlebarItem).map((item) => item.value)

  // Keyed by id so a pill keeps its element (and hover state) while its item changes.
  const ids = items.map((item) => item.id)
  return {
    ids,
    item: (id: string) => items.find((item) => item.id === id),
  }
}
export function TitlebarItems(props: { items: ReturnType<typeof useTitlebarItems>; vertical?: boolean }) {
  return (
    <>
      {props.items.ids.map((id) => {
        const entry = props.items.item(id)
        return entry ? <TitlebarItemButton key={id} item={entry} vertical={props.vertical} /> : null
      })}
    </>
  )
}
function TitlebarItemButton(props: { item: TitlebarItem; vertical?: boolean }) {
  const label = () => (
    <span
      data-slot="titlebar-update-label"
      className={clsx("shrink-0 whitespace-nowrap text-[12px] leading-4 text-v2-text-text-accent [font-weight:530] opacity-0 motion-safe:transition-all duration-150 ease-out group-hover:opacity-100 group-hover:translate-x-0 group-focus-within:opacity-100 group-focus-within:translate-x-0 motion-reduce:translate-x-0", {
        "ms-px me-4 -translate-x-2 rtl:translate-x-2": props.vertical,
        "ms-2 me-px translate-x-2 rtl:-translate-x-2": !props.vertical,
      })}
    >
      {props.item.label}
    </span>
  )

  // The pill grows to fit its label, so translated labels of any length show in full.
  return (
    <div
      data-slot="titlebar-update"
      className={clsx("group relative shrink-0 rounded-full bg-v2-background-bg-deep transition-[width] duration-150 ease-out [interpolate-size:allow-keywords] hover:z-30 hover:w-fit focus-within:z-30 focus-within:w-fit motion-reduce:transition-none", {
        "h-7 w-7 self-start": props.vertical,
        "me-3 h-5 w-5": !props.vertical,
      })}
    >
      <button
        type="button"
        className={clsx("relative z-10 flex h-full w-full items-center overflow-hidden rounded-full text-v2-icon-icon-accent transition-[background-color] duration-150 ease-out focus-visible:outline-none disabled:opacity-60 motion-reduce:transition-none [app-region:no-drag]", {
          "justify-start": props.vertical,
          "justify-end": !props.vertical,
        })}
        onClick={() => props.item.run?.()}
        disabled={!!props.item.busy}
        aria-busy={!!props.item.busy}
        aria-label={props.item.title ?? props.item.label}
        aria-pressed={props.item.pressed}
      >
        {!props.vertical && label()}
        <span
          className={clsx("flex shrink-0 items-center justify-center", {
            "size-7": props.vertical,
            "size-5": !props.vertical,
          })}
        >
          {!props.item.busy ? (
            props.item.icon ? (
              <Icon name={props.item.icon} size="small" />
            ) : (
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M7 11V3M3.5 7.63128L7 11L10.5 7.63128" stroke="currentColor" />
              </svg>
            )
          ) : (
            <span ref={syncSpinPhase} data-slot="titlebar-update-loader" aria-hidden="true" />
          )}
        </span>
        {props.vertical && label()}
      </button>
    </div>
  )
}
