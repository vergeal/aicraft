/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { JSX } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { Icon } from "@aicraft/ui/icon"
import { PagePanel } from "@/shell/page"
/**
 * One fused module page: a single scroll surface whose title, groups and cards all live in the content area.
 * The sidebar no longer draws a second list for these destinations.
 */
export function ModulePage(
  props: ParentProps<{
    label?: string
    wide?: boolean
    full?: boolean
  }>,
) {
  return (
    <PagePanel>
      <div className="module-page" data-scrollable data-full={props.full ? "" : undefined} aria-label={props.label}>
        <div className="module-page-inner" data-wide={props.wide ? "" : undefined}>
          {props.children}
        </div>
      </div>
    </PagePanel>
  )
}

/** The page title, its count, one line of context, and the page's own actions. */
export function ModuleHeader(props: {
  title: string
  count?: JSX.Element
  description?: string
  actions?: JSX.Element
}) {
  return (
    <header className="module-page-head">
      <div className="module-page-head-text">
        <h1>
          {props.title}
          {props.count && <span className="count">{props.count}</span>}
        </h1>
        {props.description && <p>{props.description}</p>}
      </div>
      {props.actions && <div className="module-page-head-actions">{props.actions}</div>}
    </header>
  )
}

/**
 * A state group: the heading carries the state and its count, so no filter bar has to. A group with a toggle
 * collapses its cards; the heading stays one row.
 */
export function ModuleGroup(
  props: ParentProps<{
    title: string
    count?: number
    collapsed?: boolean
    onToggle?: () => void
  }>,
) {
  return (
    <section className="module-group">
      <header className="module-group-head">
        {props.onToggle ? (
          <button type="button" aria-expanded={!props.collapsed} onClick={() => props.onToggle?.()}>
            <Icon name="chevron-down" size="small" className="module-group-chevron" />
            {props.title}
          </button>
        ) : (
          <span>{props.title}</span>
        )}
        {props.count !== undefined && <span className="count">{props.count}</span>}
        <span className="rule" aria-hidden="true" />
      </header>
      {!props.collapsed && props.children}
    </section>
  )
}
export type ModuleSearchState = ReturnType<typeof createModuleSearch>

/**
 * The page's search lives in a glass overlay instead of a permanent field: the page keeps only its content, and
 * the current platform's search shortcut opens the same overlay.
 */
export function createModuleSearch() {
  const [open, setOpen] = createSignal(false)
  const [query, setQuery] = createSignal("")
  const close = () => {
    setOpen(false)
    setQuery("")
  }
  useEffect(() => {
    return makeEventListener(document, "keydown", (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f") return
      event.preventDefault()
      setOpen(true)
    })
  }, [])
  return {
    open,
    query,
    setQuery,
    show: () => setOpen(true),
    close,
  }
}

/** The glass command-style overlay that owns a module page's search. */
export function ModuleSearch(props: {
  state: ModuleSearchState
  label: string
  placeholder: string
  hint?: string
  children: JSX.Element
}) {
  return (
    props.state.open() &&
    createPortal(
      <div
        className="module-search-scrim"
        onClick={(event) => event.target === event.currentTarget && props.state.close()}
      >
        <div className="module-search-panel" role="dialog" aria-modal="true" aria-label={props.label}>
          <label className="module-search-field">
            <Icon name="magnifying-glass" size="small" className="module-search-icon" />
            <input
              ref={(element) => requestAnimationFrame(() => element.focus())}
              type="search"
              value={props.state.query()}
              placeholder={props.placeholder}
              aria-label={props.label}
              onInput={(event) => props.state.setQuery(event.currentTarget.value)}
              onKeyDown={(event) => event.key === "Escape" && props.state.close()}
            />
          </label>
          <div className="module-search-results">
            {props.hint && <span className="module-search-hint">{props.hint}</span>}
            {props.children}
          </div>
        </div>
      </div>,
      document.body,
    )
  )
}
