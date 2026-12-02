import { Show } from "solid-js"
import { Icon } from "@aicraft/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { ReplicaTitlebarActions } from "@/shell/replica/titlebar-actions"
import { createTitlebarHistory } from "@/shell/titlebar/history-store"

const BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-[var(--color-icon-secondary)] hover:bg-[var(--color-hover)] hover:text-[var(--color-icon-primary)] focus-visible:outline-none focus-visible:[box-shadow:inset_0_0_0_1px_var(--color-icon-secondary)] disabled:opacity-40 disabled:pointer-events-none"

/**
 * Windows: the window bar belongs to the caption strip, so the conversation's own head — its history controls, the
 * title and the trailing actions — takes the top slice of the answer panel instead of the window's top row.
 */
export function SessionPanelHead(props: { title: string | undefined }) {
  const platform = usePlatform()
  const language = useLanguage()
  const history = createTitlebarHistory()

  return (
    <Show when={platform.platform === "desktop" && platform.os === "windows"}>
      <div
        data-slot="session-panel-head"
        class="flex h-10 shrink-0 items-center gap-1 border-b border-v2-border-border-base ps-2 pe-3"
      >
        <button
          type="button"
          class={BUTTON}
          aria-label={language.t("replica.titlebar.back")}
          disabled={!history.canBack()}
          onClick={history.back}
        >
          <Icon name="outline-arrow-left" size="small" />
        </button>
        <button
          type="button"
          class={BUTTON}
          aria-label={language.t("replica.titlebar.forward")}
          disabled={!history.canForward()}
          onClick={history.forward}
        >
          <Icon name="outline-arrow-right" size="small" />
        </button>
        <span
          data-ui="session-panel-head-title"
          class="min-w-0 flex-1 truncate px-1 text-[14px] font-[500] leading-5 text-[var(--color-text-main)]"
          dir="auto"
        >
          {props.title}
        </span>
        <div class="flex shrink-0 items-center gap-2">
          <ReplicaTitlebarActions placement="workspace" />
        </div>
      </div>
    </Show>
  )
}
