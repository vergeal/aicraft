/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { useI18n } from "@aicraft/ui/context/i18n"
import { Icon } from "@aicraft/ui/icon"
export function FileSearchBar(props: {
  pos: {
    top: number
    right: number
  }
  query: string
  index: number
  count: number
  setInput: (el: HTMLInputElement) => void
  onInput: (value: string) => void
  onKeyDown: (event: KeyboardEvent) => void
  onClose: () => void
  onPrev: () => void
  onNext: () => void
}) {
  const i18n = useI18n()
  return createPortal(
    <div
      className="fixed z-50 flex h-8 items-center gap-2 rounded-md border border-v2-border-border-base bg-background-base px-3 shadow-md"
      style={{
        top: `${props.pos.top}px`,
        right: `${props.pos.right}px`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Icon name="magnifying-glass" size="small" className="text-v2-icon-icon-muted shrink-0" />
      <input
        ref={props.setInput}
        placeholder={i18n.t("ui.fileSearch.placeholder")}
        value={props.query}
        className="w-40 bg-transparent outline-none text-14-regular text-v2-text-text-base placeholder:text-v2-text-text-faint"
        onInput={(e) => props.onInput(e.currentTarget.value)}
        onKeyDown={(e) => props.onKeyDown(e as KeyboardEvent)}
      />
      <div
        className="shrink-0 text-12-regular text-v2-text-text-faint tabular-nums text-right"
        style={{
          width: "10ch",
        }}
      >
        {props.count ? `${props.index + 1}/${props.count}` : "0/0"}
      </div>
      <div className="flex items-center">
        <button
          type="button"
          className="size-6 grid place-items-center rounded text-v2-icon-icon-muted hover:bg-surface-base-hover hover:text-v2-icon-icon-base disabled:opacity-40 disabled:pointer-events-none"
          disabled={props.count === 0}
          aria-label={i18n.t("ui.fileSearch.previousMatch")}
          onClick={props.onPrev}
        >
          <Icon name="chevron-down" size="small" className="rotate-180" />
        </button>
        <button
          type="button"
          className="size-6 grid place-items-center rounded text-v2-icon-icon-muted hover:bg-surface-base-hover hover:text-v2-icon-icon-base disabled:opacity-40 disabled:pointer-events-none"
          disabled={props.count === 0}
          aria-label={i18n.t("ui.fileSearch.nextMatch")}
          onClick={props.onNext}
        >
          <Icon name="chevron-down" size="small" />
        </button>
      </div>
      <button
        type="button"
        className="size-6 grid place-items-center rounded text-v2-icon-icon-muted hover:bg-surface-base-hover hover:text-v2-icon-icon-base"
        aria-label={i18n.t("ui.fileSearch.close")}
        onClick={props.onClose}
      >
        <Icon name="close-small" size="small" />
      </button>
    </div>,
    document.body,
  )
}
