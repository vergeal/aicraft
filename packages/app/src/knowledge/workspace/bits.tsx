import { Icon } from "@aicraft/ui/icon"
import { createMemo, For, Show, type ComponentProps, type JSX } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import type { KnowledgeFile } from "../store"
import { useWorkspace } from "./context"
import { fileProgress, fileStatus, statusLabelKey, statusTone } from "./format"
import type { WorkspaceView } from "./state"

/** Every icon the workspace may name, taken from the one icon set the app ships. */
export type IconName = ComponentProps<typeof Icon>["name"]

/** One view of the workspace: the section the prototype draws inside its single page column. */
export function View(props: { name: WorkspaceView; children: JSX.Element }) {
  const ws = useWorkspace()

  return (
    <section class="kb-view" data-view={props.name} data-active={ws.ui.store.view === props.name ? "" : undefined}>
      {props.children}
    </section>
  )
}

/** The one status mark the prototype draws: a dot and a short label, never a colored pill. */
export function FileStatus(props: { file: KnowledgeFile }) {
  const language = useLanguage()
  const status = () => fileStatus(props.file)
  const progress = () => fileProgress(props.file)

  return (
    <span class="kb-status" data-state={statusTone(status())}>
      <span class="kb-dot" aria-hidden="true" />
      {language.t(statusLabelKey(status()))}
      <Show when={status() === "parsing" || status() === "indexing"}>
        <span> {progress()}%</span>
      </Show>
    </span>
  )
}

/** Every document keeps one glyph; the format lives in its type column, not in a per-format icon. */
export function FileGlyph() {
  return <Icon name="file-document" class="ico" />
}

/** Tab stays inside an open modal; Escape and the scrim own dismissal. */
export function trapModalTab(event: KeyboardEvent, node: HTMLElement | undefined) {
  if (event.key !== "Tab" || !node) return

  const focusable = [
    ...node.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ]

  const first = focusable[0]
  const last = focusable[focusable.length - 1]

  if (!first || !last) return

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()

    return
  }

  if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

export function LibraryGlyph() {
  return <Icon name="library" class="ico" />
}

/** Page numbers for a list that cannot hold everything: first, last, the current window, and gaps. */
export function Pager(props: { page: number; count: number; onPage: (page: number) => void }) {
  const language = useLanguage()
  const items = createMemo(() => pagerItems(props.page, props.count))

  return (
    <Show when={props.count > 1}>
      <nav class="kb-pager" aria-label={language.t("knowledge.workspace.pager.label")}>
        <button
          class="kb-pager-step"
          type="button"
          disabled={props.page <= 1}
          onClick={() => props.onPage(props.page - 1)}
        >
          {language.t("knowledge.workspace.pager.previous")}
        </button>
        <For each={items()}>
          {(item) => (
            <Show
              when={item > 0}
              fallback={
                <span class="kb-pager-gap" aria-hidden="true">
                  …
                </span>
              }
            >
              <button
                class="kb-pager-num"
                type="button"
                aria-current={item === props.page ? "page" : undefined}
                aria-label={language.t("knowledge.workspace.pager.page", { page: item })}
                onClick={() => props.onPage(item)}
              >
                {item}
              </button>
            </Show>
          )}
        </For>
        <button
          class="kb-pager-step"
          type="button"
          disabled={props.page >= props.count}
          onClick={() => props.onPage(props.page + 1)}
        >
          {language.t("knowledge.workspace.pager.next")}
        </button>
      </nav>
    </Show>
  )
}

/** 0 marks an omitted run between two page numbers. */
function pagerItems(page: number, count: number) {
  if (count <= 7) return Array.from({ length: count }, (_, index) => index + 1)

  const numbers = [...new Set([1, page - 1, page, page + 1, count])]
    .filter((item) => item >= 1 && item <= count)
    .sort((left, right) => left - right)

  return numbers.flatMap((item, index) => {
    const previous = numbers[index - 1]

    return previous !== undefined && item - previous > 1 ? [0, item] : [item]
  })
}
