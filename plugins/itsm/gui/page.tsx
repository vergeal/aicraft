import type { Context, IpcClient } from "@aicraft/aix/gui"
import { ItsmPage } from "./ipc.js"

type PageProps = {
  readonly ctx: Context
  readonly page: IpcClient<typeof ItsmPage.spec>
}

/**
 * 空骨架：只保留版式与层级，不放任何文案。
 * 每一段文字都退化成同尺寸的占位块，等文案定下来再逐块替换，
 * 这样评审的是结构，不会被临时措辞带跑。
 */
export function Page(props: PageProps) {
  return (
    <div class="itsm-page" data-scrollable>
      <div class="itsm-shell">
        <header class="itsm-top">
          <div class="itsm-id">
            <span class="itsm-mark" aria-hidden="true">
              <props.ctx.ui.Icon name="file-document" size="large" />
            </span>
            <div class="itsm-hello">
              <span class="itsm-skeleton" data-shape="title" aria-hidden="true" />
              <span class="itsm-skeleton" data-shape="line" aria-hidden="true" />
            </div>
          </div>
          <span class="itsm-skeleton" data-shape="action" aria-hidden="true" />
        </header>

        <section class="itsm-task">
          <div class="itsm-task-copy">
            <span class="itsm-skeleton" data-shape="kicker" aria-hidden="true" />
            <span class="itsm-skeleton" data-shape="heading" aria-hidden="true" />
            <span class="itsm-skeleton" data-shape="line" aria-hidden="true" />
            <span class="itsm-skeleton" data-shape="note" aria-hidden="true" />
          </div>
          <ol class="itsm-ribbon">
            <li class="itsm-ribbon-step">
              <span class="itsm-ribbon-dot" aria-hidden="true" />
              <span class="itsm-skeleton" data-shape="label" aria-hidden="true" />
            </li>
            <li class="itsm-ribbon-step">
              <span class="itsm-ribbon-dot" aria-hidden="true" />
              <span class="itsm-skeleton" data-shape="label" aria-hidden="true" />
            </li>
            <li class="itsm-ribbon-step">
              <span class="itsm-ribbon-dot" aria-hidden="true" />
              <span class="itsm-skeleton" data-shape="label" aria-hidden="true" />
            </li>
          </ol>
        </section>

        <section class="itsm-sheet">
          <header class="itsm-sheet-head">
            <span class="itsm-skeleton" data-shape="heading" aria-hidden="true" />
            <span class="itsm-skeleton" data-shape="hint" aria-hidden="true" />
          </header>

          <div class="itsm-sheet-body">
            <div class="itsm-field">
              <span class="itsm-skeleton" data-shape="label" aria-hidden="true" />
              <span class="itsm-skeleton" data-shape="input" aria-hidden="true" />
            </div>

            <div class="itsm-field">
              <span class="itsm-skeleton" data-shape="label" aria-hidden="true" />
              <span class="itsm-person">
                <span class="itsm-person-avatar" aria-hidden="true" />
                <span class="itsm-person-lines">
                  <span class="itsm-skeleton" data-shape="line" aria-hidden="true" />
                  <span class="itsm-skeleton" data-shape="meta" aria-hidden="true" />
                </span>
                <span class="itsm-person-check" aria-hidden="true" />
              </span>
            </div>

            <span class="itsm-more">
              <span class="itsm-skeleton" data-shape="line" aria-hidden="true" />
            </span>
          </div>

          <footer class="itsm-sheet-foot">
            <span class="itsm-skeleton" data-shape="cta" aria-hidden="true" />
            <span class="itsm-skeleton" data-shape="hint" aria-hidden="true" />
          </footer>
        </section>

        <section class="itsm-history">
          <header class="itsm-history-head">
            <span class="itsm-skeleton" data-shape="heading" aria-hidden="true" />
            <span class="itsm-skeleton" data-shape="count" aria-hidden="true" />
          </header>
          <div class="itsm-history-list">
            <div class="itsm-history-row">
              <span class="itsm-history-dot" aria-hidden="true" />
              <span class="itsm-history-main">
                <span class="itsm-skeleton" data-shape="line" aria-hidden="true" />
                <span class="itsm-skeleton" data-shape="meta" aria-hidden="true" />
              </span>
              <span class="itsm-skeleton" data-shape="chip" aria-hidden="true" />
            </div>
            <div class="itsm-history-row">
              <span class="itsm-history-dot" aria-hidden="true" />
              <span class="itsm-history-main">
                <span class="itsm-skeleton" data-shape="line" aria-hidden="true" />
                <span class="itsm-skeleton" data-shape="meta" aria-hidden="true" />
              </span>
              <span class="itsm-skeleton" data-shape="chip" aria-hidden="true" />
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
