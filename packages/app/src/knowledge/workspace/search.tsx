/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import { useEffect, useMemo } from "react"
import { useLanguage } from "@/runtime/i18n/language"
import { View } from "./bits"
import { useWorkspace } from "./context"
import { transition, visibleHits, type SearchState } from "./search-machine"
const DEBOUNCE_MS = 260

/** Search runs against the same server index Agents retrieve from, so results match what they see. */
export function SearchView() {
  const ws = useWorkspace()
  const language = useLanguage()
  const [state, setState] = createSignal<SearchState>({
    status: "idle",
  })
  const [elapsed, setElapsed] = createSignal(0)
  let attempt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let input!: HTMLInputElement
  const libraries = () => ws.knowledge.libraries.libraries().filter((library) => library.files.length > 0)
  const selectedLibraries = () => new Set(ws.ui.store.searchLibraries)
  const hits = useMemo(() => visibleHits(state), [state])
  const failureMessage = () => {
    const current = state
    return current.status === "failed" ? current.message : ""
  }
  const scoped = useMemo(() => {
    const selected = selectedLibraries()
    return selected.size ? hits.filter((hit) => selected.has(hit.libraryID)) : hits
  }, [hits])
  const run = async (query: string) => {
    const current = ++attempt
    setState((state) =>
      transition(state, {
        type: "query.submitted",
        query,
        attempt: current,
      }),
    )
    const started = Date.now()
    try {
      const found = await ws.data.search(query)
      setState((state) =>
        transition(state, {
          type: "query.completed",
          attempt: current,
          hits: found,
          elapsed: Date.now() - started,
        }),
      )
      setElapsed(Date.now() - started)
    } catch (error) {
      setState((state) =>
        transition(state, {
          type: "query.failed",
          attempt: current,
          message: error instanceof Error ? error.message : String(error),
        }),
      )
    }
  }
  useEffect(() => {
    const query = ws.ui.store.searchQuery.trim()
    if (timer) clearTimeout(timer)
    if (!query) {
      attempt += 1
      setState((state) =>
        transition(state, {
          type: "query.cleared",
        }),
      )
      return
    }
    timer = setTimeout(() => void run(query), DEBOUNCE_MS)
  }, [])
  useEffect(() => {
    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [])
  useEffect(() => input.focus(), [])
  useEffect(() => {
    // The sidebar shortcut reopens search on an already visible view, so focus is an explicit event.
    ws.ui.store.searchFocused
    input?.focus()
  }, [])
  const openHit = async (hit: { libraryID: string; path: string }) => {
    await ws.data.refreshLibrary(hit.libraryID).catch(() => undefined)
    ws.openDocument(hit.libraryID, hit.path)
  }
  const toggleLibrary = (libraryID: string, checked: boolean) =>
    ws.ui.setStore("searchLibraries", (current) =>
      checked ? [...new Set([...current, libraryID])] : current.filter((id) => id !== libraryID),
    )
  const clear = () => {
    ws.ui.setStore({
      searchQuery: "",
      searchLibraries: [],
    })
    input?.focus()
  }
  const countOf = (libraryID: string) => hits.filter((hit) => hit.libraryID === libraryID).length
  return (
    <View name="search">
      <div className="kb-scroll" data-scrollable>
        <div className="kb-page">
          <button className="kb-back" type="button" onClick={() => ws.ui.go("libraries")}>
            <Icon name="outline-arrow-left" className="ico ico-sm" />
            {language.t("knowledge.workspace.title")}
          </button>

          <header className="kb-head">
            <div>
              <h1>{language.t("knowledge.workspace.search.title")}</h1>
              <p>{language.t("knowledge.workspace.search.description")}</p>
            </div>
            <div className="kb-tools">
              <button className="kb-neutral" type="button" onClick={() => ws.ui.go("jobs")}>
                <Icon name="outline-list-changelog" className="ico ico-sm" />
                {language.t("knowledge.workspace.search.jobs")}
              </button>
            </div>
          </header>

          <label className="kb-search" data-wide>
            <Icon name="magnifying-glass" className="ico ico-sm" />
            <input
              ref={(el) => { if (el) input = el }}
              type="search"
              placeholder={language.t("knowledge.workspace.search.placeholder")}
              autoComplete="off"
              spellCheck={false}
              value={ws.ui.store.searchQuery}
              onInput={(event) => ws.ui.setStore("searchQuery", event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void run(ws.ui.store.searchQuery.trim())
              }}
            />
            {ws.ui.store.searchQuery && (
              <button
                className="kb-icon-btn"
                type="button"
                aria-label={language.t("knowledge.workspace.search.clear")}
                onClick={clear}
              >
                <Icon name="close" className="ico ico-sm" />
              </button>
            )}
          </label>

          <div className="kb-meta">
            {ws.ui.store.searchQuery.trim() ? (
              <>
                <span>
                  {language.t("knowledge.workspace.search.found", {
                    count: scoped.length,
                  })}
                </span>
                <span className="kb-sep" aria-hidden="true" />
                <span>
                  {state.status === "searching"
                    ? language.t("knowledge.workspace.search.searching")
                    : language.t("knowledge.workspace.search.elapsed", {
                        ms: elapsed,
                      })}
                </span>
              </>
            ) : (
              <span>{language.t("knowledge.workspace.search.idle")}</span>
            )}
          </div>

          {ws.ui.store.searchQuery.trim() && libraries().length > 1 && (
            <div className="kb-facets" aria-label={language.t("knowledge.workspace.search.facets")}>
              {libraries().map((library) => (
                <label className="kb-chip">
                  <input
                    type="checkbox"
                    checked={selectedLibraries().has(library.id)}
                    onChange={(event) => toggleLibrary(library.id, event.currentTarget.checked)}
                  />
                  <span>{library.name}</span>
                  <span className="kb-chip-count">{countOf(library.id)}</span>
                </label>
              ))}
              {selectedLibraries().size > 0 && (
                <button className="kb-neutral" type="button" onClick={() => ws.ui.setStore("searchLibraries", [])}>
                  {language.t("knowledge.workspace.search.facet.clear")}
                </button>
              )}
            </div>
          )}

          <div className="kb-search-results" data-static role="list">
            {state.status !== "idle" ? (
              state.status !== "searching" ? (
                state.status !== "failed" ? (
                  scoped.length > 0 ? (
                    scoped.map((hit) => (
                      <button
                        className="kb-search-hit"
                        data-rich
                        type="button"
                        role="listitem"
                        onClick={() => void openHit(hit)}
                      >
                        <Icon name="file-document" className="ico ico-sm" />
                        <span className="kb-search-hit-copy">
                          <span className="kb-search-hit-name">{hit.name}</span>
                          <span className="kb-search-hit-excerpt">
                            <Highlight text={hit.text} query={ws.ui.store.searchQuery} />
                          </span>
                        </span>
                        <em>
                          {hit.libraryName}
                          {` › ${language.t("knowledge.workspace.search.part", {
                            ordinal: hit.ordinal + 1,
                          })}`}
                        </em>
                      </button>
                    ))
                  ) : (
                    <div className="kb-empty">
                      <span className="kb-empty-glyph">
                        <Icon name="magnifying-glass" className="ico" />
                      </span>
                      <h2>
                        {language.t("knowledge.workspace.search.none.title", {
                          query: ws.ui.store.searchQuery.trim(),
                        })}
                      </h2>
                      <p>{language.t("knowledge.workspace.search.none.hint")}</p>
                      <button className="kb-neutral" type="button" onClick={clear}>
                        {language.t("knowledge.workspace.search.facet.clear")}
                      </button>
                    </div>
                  )
                ) : (
                  <div className="kb-empty">
                    <span className="kb-empty-glyph">
                      <Icon name="outline-hexagonal-warning" className="ico" />
                    </span>
                    <h2>{language.t("knowledge.workspace.search.failed.title")}</h2>
                    <p>{failureMessage()}</p>
                    <button className="kb-neutral" type="button" onClick={() => void run(ws.ui.store.searchQuery)}>
                      {language.t("knowledge.workspace.search.retry")}
                    </button>
                  </div>
                )
              ) : (
                [0, 1, 2, 3].map(() => (
                  <div className="kb-skel">
                    <span
                      className="kb-sk"
                      style={{
                        width: "32%",
                      }}
                    />
                    <span
                      className="kb-sk"
                      style={{
                        width: "72%",
                      }}
                    />
                    <span
                      className="kb-sk"
                      style={{
                        width: "54%",
                      }}
                    />
                  </div>
                ))
              )
            ) : (
              <div className="kb-empty">
                <span className="kb-empty-glyph">
                  <Icon name="magnifying-glass" className="ico" />
                </span>
                <h2>{language.t("knowledge.workspace.search.empty.title")}</h2>
                <p>{language.t("knowledge.workspace.search.empty.hint")}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </View>
  )
}

/** The query stays visible inside the passage that matched. */
function Highlight(props: { text: string; query: string }) {
  const pieces = useMemo(() => {
    const query = props.query.trim()
    if (!query)
      return [
        {
          text: props.text,
          match: false,
        },
      ]
    const lower = props.text.toLocaleLowerCase()
    const needle = query.toLocaleLowerCase()
    const parts: Array<{
      text: string
      match: boolean
    }> = []
    let at = 0
    while (at < props.text.length) {
      const found = lower.indexOf(needle, at)
      if (found === -1) {
        parts.push({
          text: props.text.slice(at),
          match: false,
        })
        break
      }
      if (found > at)
        parts.push({
          text: props.text.slice(at, found),
          match: false,
        })
      parts.push({
        text: props.text.slice(found, found + needle.length),
        match: true,
      })
      at = found + needle.length
    }
    return parts
  }, [])
  return pieces.map((piece) => (piece.match ? <mark>{piece.text}</mark> : <>{piece.text}</>))
}
