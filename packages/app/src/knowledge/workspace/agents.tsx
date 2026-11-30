/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { View } from "./bits"
import { useWorkspace } from "./context"
import type { MenuItem } from "./state"

/**
 * Access is granted per project: assigning a library lets every Agent of this project read it, so the
 * list is shown per Agent while the operation stays one assignment per library.
 */
export function AgentsView() {
  const ws = useWorkspace()
  // The navigation state is an external store; each rendered field is read
  // through a selector so a change repaints this view.
  const ui = {
    agentLibraryID: ws.ui.useStore((state) => state.agentLibraryID),
  }
  const language = useLanguage()
  const libraries = () => ws.knowledge.libraries.libraries()
  // Derived every render: picking an agent library writes `agentLibraryID`, and the library list loads after the
  // first render; frozen, the pane kept the first render's `undefined`.
  const selected = (() => {
    const id = ui.agentLibraryID
    const found = id ? libraries().find((library) => library.id === id) : undefined
    return found ?? libraries()[0]
  })()
  const linked = () => {
    const library = selected
    return library && ws.data.isLinked(library.id) ? ws.data.agents : []
  }
  const candidates = () => libraries().filter((library) => !ws.data.isLinked(library.id))
  const link = async (libraryID: string) => {
    const library = ws.knowledge.libraries.get(libraryID)
    if (!library) return
    try {
      await ws.data.link(library)
      ws.ui.notify(
        language.t("knowledge.workspace.agents.linked", {
          name: library.name,
        }),
      )
    } catch (error) {
      ws.ui.notify(error instanceof Error ? error.message : String(error))
    }
  }
  const unlink = async (libraryID: string) => {
    const library = ws.knowledge.libraries.get(libraryID)
    if (!library) return
    try {
      await ws.data.unlink(libraryID)
      ws.ui.notify(
        language.t("knowledge.workspace.agents.unlinked", {
          name: library.name,
        }),
      )
    } catch (error) {
      ws.ui.notify(error instanceof Error ? error.message : String(error))
    }
  }
  const addMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!(event.currentTarget instanceof HTMLElement)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const items: MenuItem[] = candidates().map((library) => ({
      label: library.name,
      icon: "library",
      onSelect: () => void link(library.id),
    }))
    if (!items.length) {
      ws.ui.notify(language.t("knowledge.workspace.agents.noneAvailable"))
      return
    }
    ws.ui.openMenu({
      x: rect.right,
      y: rect.bottom + 4,
      items,
    })
  }
  return (
    <View name="agents">
      <div className="kb-scroll" data-scrollable>
        <div className="kb-page">
          <button className="kb-back" type="button" onClick={() => ws.ui.go("libraries")}>
            <Icon name="outline-arrow-left" className="ico ico-sm" />
            {language.t("knowledge.workspace.title")}
          </button>

          <header className="kb-head">
            <div>
              <h1>{language.t("knowledge.workspace.agents.title")}</h1>
              <p>{language.t("knowledge.workspace.agents.description")}</p>
            </div>
            <div className="kb-tools">
              <button className="kb-primary" type="button" onClick={addMenu}>
                <Icon name="plus" className="ico ico-sm" />
                {language.t("knowledge.workspace.agents.add")}
              </button>
            </div>
          </header>

          {libraries().length > 0 ? (
            <>
              <div className="kb-toolbar">
                <span className="kb-toolbar-label">{language.t("knowledge.workspace.agents.pick")}</span>
                <div className="kb-facets">
                  {libraries().map((library) => (
                    <button
                      className="kb-chip"
                      type="button"
                      aria-pressed={selected?.id === library.id}
                      onClick={() => ws.ui.setStore("agentLibraryID", library.id)}
                    >
                      <span>{library.name}</span>
                      {ws.data.isLinked(library.id) && (
                        <span className="kb-dot" data-state="ready" aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
              <section className="kb-section">
                <div className="kb-section-head">
                  <h2>{language.t("knowledge.workspace.agents.granted")}</h2>
                  <span className="kb-section-count">
                    {language.t("knowledge.workspace.agents.count", {
                      count: linked().length,
                    })}
                  </span>
                  <span className="kb-spacer" />
                  {selected && ws.data.isLinked(selected!.id) && (
                    <button className="kb-row-link" type="button" data-danger onClick={() => void unlink(selected!.id)}>
                      {language.t("knowledge.workspace.agents.removeLibrary")}
                    </button>
                  )}
                </div>

                {selected && ws.data.isLinked(selected!.id) ? (
                  <div className="kb-item-rows">
                    {linked().map((agent) => (
                      <div className="kb-item">
                        <span className="kb-avatar">{agent.name.slice(0, 1).toLocaleUpperCase()}</span>
                        <span className="kb-item-body">
                          <span className="kb-item-title">{agent.name}</span>
                          {agent.description && <span className="kb-item-sub">{agent.description}</span>}
                        </span>
                        <span className="kb-badge">{language.t("knowledge.workspace.agents.readonly")}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="kb-empty kb-empty-inline">
                    <span className="kb-empty-glyph">
                      <Icon name="outline-brain" className="ico" />
                    </span>
                    <h2>{language.t("knowledge.workspace.agents.empty.title")}</h2>
                    <p>{language.t("knowledge.workspace.agents.empty.hint")}</p>
                    <button className="kb-primary" type="button" onClick={() => void link(selected!.id)}>
                      {language.t("knowledge.workspace.agents.empty.action")}
                    </button>
                  </div>
                )}

                {selected && ws.data.isLinked(selected!.id) && (
                  <p className="kb-note">{language.t("knowledge.workspace.agents.note")}</p>
                )}

                {!ws.data.connected() && (
                  <p className="kb-note" data-tone="warning">
                    {language.t("knowledge.workspace.agents.offline")}
                  </p>
                )}
              </section>
            </>
          ) : (
            <div className="kb-empty">
              <span className="kb-empty-glyph">
                <Icon name="library" className="ico" />
              </span>
              <h2>{language.t("knowledge.workspace.agents.emptyLibraries.title")}</h2>
              <p>{language.t("knowledge.workspace.agents.emptyLibraries.hint")}</p>
            </div>
          )}
        </div>
      </div>
    </View>
  )
}
