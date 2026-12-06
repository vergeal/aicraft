import { Icon } from "@aicraft/ui/icon"
import { getFilename } from "@aicraft/util/path"
import { For, Show, createMemo, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import type { KnowledgeLibrary } from "../store"
import { LibraryGlyph, View } from "./bits"
import { useWorkspace } from "./context"

/**
 * Grants libraries to projects. A library can serve several projects and a project can hold several
 * libraries, so the page always names the project it acts for: granting here never relies on which
 * project the window happened to use last.
 */
export function AccessView() {
  const ws = useWorkspace()
  const language = useLanguage()
  const [busy, setBusy] = createStore<{ libraryID: string | undefined }>({ libraryID: undefined })

  const libraries = () => ws.knowledge.libraries.libraries()
  const projects = () => ws.data.projects()
  const project = () => ws.data.project()
  const projectName = (entry: ReturnType<typeof project>) =>
    entry ? entry.name || getFilename(entry.worktree) : ""

  const granted = createMemo(() => libraries().filter((library) => ws.data.isAssigned(library.id)))

  onMount(() => void ws.data.refreshLibrary())

  const toggle = async (library: KnowledgeLibrary) => {
    const target = project()

    if (!target || busy.libraryID) return
    setBusy("libraryID", library.id)

    try {
      if (ws.data.isAssigned(library.id)) {
        await ws.data.unassign(library.id, target.id)
        ws.ui.notify(
          language.t("knowledge.workspace.access.revoked", {
            name: library.name,
            project: projectName(target),
          }),
        )

        return
      }

      await ws.data.assign(library, target.id)
      ws.ui.notify(
        language.t("knowledge.workspace.access.granted", {
          name: library.name,
          project: projectName(target),
        }),
      )
    } catch (error) {
      ws.ui.notify(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy("libraryID", undefined)
    }
  }

  return (
    <View name="access">
      <div class="kb-scroll" data-scrollable>
        <div class="kb-page">
          <header class="kb-head">
            <div>
              <h1>{language.t("knowledge.workspace.access.title")}</h1>
              <p>{language.t("knowledge.workspace.access.description")}</p>
            </div>
          </header>

          <Show
            when={projects().length > 0}
            fallback={
              <div class="kb-empty">
                <span class="kb-empty-glyph">
                  <Icon name="lock" class="ico" />
                </span>
                <h2>{language.t("knowledge.workspace.access.emptyProjects.title")}</h2>
                <p>{language.t("knowledge.workspace.access.emptyProjects.hint")}</p>
              </div>
            }
          >
            <div class="kb-toolbar">
              <span class="kb-toolbar-label">{language.t("knowledge.workspace.access.project")}</span>
              <div class="kb-facets">
                <For each={projects()}>
                  {(entry) => (
                    <button
                      class="kb-chip"
                      type="button"
                      aria-pressed={project()?.id === entry.id}
                      onClick={() => ws.ui.setStore("accessProjectID", entry.id)}
                    >
                      <span>{entry.name || getFilename(entry.worktree)}</span>
                    </button>
                  )}
                </For>
              </div>
            </div>

            <section class="kb-section">
              <div class="kb-section-head">
                <h2>
                  {language.t("knowledge.workspace.access.granted", {
                    project: projectName(project()),
                  })}
                </h2>
                <span class="kb-section-count">
                  {language.t("knowledge.workspace.access.count", { count: granted().length })}
                </span>
              </div>

              <Show
                when={libraries().length > 0}
                fallback={
                  <div class="kb-empty kb-empty-inline">
                    <span class="kb-empty-glyph">
                      <Icon name="library" class="ico" />
                    </span>
                    <h2>{language.t("knowledge.workspace.access.emptyLibraries.title")}</h2>
                    <p>{language.t("knowledge.workspace.access.emptyLibraries.hint")}</p>
                  </div>
                }
              >
                <div class="kb-item-rows">
                  <For each={libraries()}>
                    {(library) => (
                      <div class="kb-item">
                        <span class="kb-item-glyph">
                          <LibraryGlyph />
                        </span>
                        <span class="kb-item-body">
                          <span class="kb-item-title">{library.name}</span>
                          <Show when={library.description}>
                            {(description) => <span class="kb-item-sub">{description()}</span>}
                          </Show>
                        </span>
                        <span class="kb-badge">
                          {language.plural("knowledge.files", library.files.length, {
                            count: library.files.length,
                          })}
                        </span>
                        <Show when={ws.data.isAssigned(library.id)}>
                          <span class="kb-dot" data-state="ready" aria-hidden="true" />
                        </Show>
                        <button
                          class="kb-neutral"
                          type="button"
                          aria-pressed={ws.data.isAssigned(library.id)}
                          disabled={busy.libraryID === library.id || !project()}
                          onClick={() => void toggle(library)}
                        >
                          {language.t(
                            ws.data.isAssigned(library.id)
                              ? "knowledge.workspace.access.assigned"
                              : "knowledge.workspace.access.assign",
                          )}
                        </button>
                      </div>
                    )}
                  </For>
                </div>
              </Show>

              <p class="kb-note">{language.t("knowledge.workspace.access.note")}</p>

              <Show when={!ws.data.connected()}>
                <p class="kb-note" data-tone="warning">
                  {language.t("knowledge.workspace.access.offline")}
                </p>
              </Show>
            </section>
          </Show>
        </div>
      </div>
    </View>
  )
}
