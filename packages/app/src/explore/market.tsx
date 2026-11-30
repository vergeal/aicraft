/** @jsxImportSource react */
import { PluginGlyph } from "@/explore/plugin-icon"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { ReactNode } from "react"
import "./explore.css"
/** Where an entry comes from; the row's accessible label names it. */
export type MarketSource = {
  kind: "builtin" | "package" | "local" | "sdk" | "project" | "available"
  label: string
}

/** One row of the market: the entry's identity, one line about it, and what the row does. */
export type MarketEntry = {
  key: string
  name: string
  description: string
  source: MarketSource
  /** The identity colour bucket for the tile; entries without a manifest mark show their initial on it. */
  tone: number
  /** The entry's own inline SVG mark, when its manifest declares one. */
  icon?: string
  /** The fallback mark a tile without an icon shows: the shared skill glyph or the shared plugin glyph. */
  glyph: "skill" | "plugin"
  /** A short chip after the name, such as the marker on a skill that ships with the app. */
  badge?: string
  failed: boolean
  /** What a screen reader hears for the whole row. */
  label: string
  /** Opens the entry's own page. */
  open: () => void
  /** Installs the entry; absent when the row is already installed. */
  install?: () => void
  /** What a screen reader hears on the install button. */
  installLabel?: string
}
export type MarketSection = {
  key: string
  title: string
  entries: MarketEntry[]
}
export type MarketGroup = {
  key: string
  title: string
  entries: MarketEntry[]
  sections?: readonly MarketSection[]
}
export type MarketTab = {
  id: string
  label: string
  selected: boolean
  onSelect: () => void
}

/** The shared skill mark: two stacked cards with an instruction bar and a spark, painted in the tile's own colour. */
function SkillGlyph() {
  return (
    <svg
      className="explore-market-glyph"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="8.5" y="3.25" width="11.25" height="13" rx="2.75" opacity=".5" />
      <rect x="4.25" y="7.25" width="11.25" height="13.5" rx="2.75" />
      <path d="M7.25 11.5h5" />
      <path d="M16.1 15.2c.21 1.32.75 1.86 2.07 2.07-1.32.21-1.86.75-2.07 2.07-.21-1.32-.75-1.86-2.07-2.07 1.32-.21 1.86-.75 2.07-2.07Z" />
    </svg>
  )
}

/**
 * The market list: a title and its tools, then one group per installed shelf, each split into the client's
 * categories with two rows per line. A row opens the entry, and the trailing mark installs it or reports that it is
 * installed.
 */
export function ExploreMarket(props: {
  sectionKey: string
  tabsLabel: string
  tabs: readonly MarketTab[]
  title: string
  description: string
  query: string
  searchPlaceholder: string
  searchLabel: string
  onQuery: (value: string) => void
  setField: (element: HTMLInputElement) => void
  refreshLabel: string
  refreshing: boolean
  onRefresh: () => void
  addLabel?: string
  onAdd?: () => void
  loading: boolean
  groups: readonly MarketGroup[]
  emptyTitle: string
  emptyHint: string
  alert?: ReactNode
}) {
  return (
    <div className="explore-market">
      <div className="explore-market-tabs" role="tablist" aria-label={props.tabsLabel}>
        {props.tabs.map((tab) => (
          <button
            type="button"
            role="tab"
            aria-selected={tab.selected}
            data-selected={tab.selected ? "" : undefined}
            onClick={() => tab.onSelect()}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <header className="explore-market-head">
        <div>
          <h1>{props.title}</h1>
          <p className="explore-market-sub">{props.description}</p>
        </div>

        <div className="explore-market-tools">
          <label className="explore-market-search">
            <Icon name="magnifying-glass" size="small" className="explore-market-search-icon" />
            <input
              ref={(element) => {
                if (element) props.setField(element)
              }}
              type="search"
              value={props.query}
              placeholder={props.searchPlaceholder}
              aria-label={props.searchLabel}
              autoComplete="off"
              spellCheck={false}
              onInput={(event) => props.onQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape") return
                props.onQuery("")
                event.currentTarget.blur()
              }}
            />
          </label>

          <button
            type="button"
            className="explore-market-icon"
            aria-label={props.refreshLabel}
            aria-busy={props.refreshing}
            disabled={props.refreshing}
            onClick={() => props.onRefresh()}
          >
            <Icon name="refresh" size="small" />
          </button>

          {props.onAdd && (
            <button type="button" className="explore-market-add" onClick={() => props.onAdd?.()}>
              {props.addLabel}
              <Icon name="chevron-down" size="small" />
            </button>
          )}
        </div>
      </header>

      {props.alert}

      {!props.loading ? (
        props.groups.length > 0 ? (
          <>
            {/* A new shelf rebuilds the list, so its groups replay the entrance instead of swapping in place. */}
            {props.sectionKey && (
              <div className="explore-market-groups" data-section={props.sectionKey}>
                {props.groups.map((group) => (
                  <section className="explore-market-group">
                    <div className="explore-market-group-head">
                      <h2 className="explore-market-group-title">{group.title}</h2>
                      <span className="explore-market-group-rule" aria-hidden="true" />
                    </div>
                    {group.sections ? (
                      group.sections.map((section) => (
                        <div className="explore-market-section">
                          <h3 className="explore-market-section-title">{section.title}</h3>
                          <MarketRows entries={section.entries} />
                        </div>
                      ))
                    ) : (
                      <MarketRows entries={group.entries} />
                    )}
                  </section>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="explore-market-empty">
            <strong>{props.emptyTitle}</strong>
            <span>{props.emptyHint}</span>
          </div>
        )
      ) : (
        <div className="explore-market-loading" aria-busy="true">
          <Loader />
        </div>
      )}
    </div>
  )
}

/** One grid of rows: two per line, or one when the content column is narrow. */
function MarketRows(props: { entries: readonly MarketEntry[] }) {
  return (
    <div className="explore-market-items">
      {props.entries.map((entry) => (
        <MarketRow entry={entry} />
      ))}
    </div>
  )
}

/** One entry: the tile, the name with its origin, one line of description, and the install mark. */
function MarketRow(props: { entry: MarketEntry }) {
  const entry = props.entry
  const activate = () => entry.open()
  return (
    <div
      className="explore-market-row"
      role="button"
      tabIndex={0}
      data-failed={entry.failed ? "" : undefined}
      aria-label={entry.label}
      onClick={activate}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return
        event.preventDefault()
        activate()
      }}
    >
      <span className="explore-market-tile" data-tone={entry.icon ? undefined : entry.tone} aria-hidden="true">
        {entry.icon ? (
          // A plugin supplies inline SVG markup, not a React tree, so it is inserted as markup.
          <span className="explore-market-mark" dangerouslySetInnerHTML={{ __html: entry.icon }} />
        ) : entry.glyph === "skill" ? (
          <SkillGlyph />
        ) : (
          <PluginGlyph size={24} />
        )}
      </span>

      <span className="explore-market-copy">
        <span className="explore-market-title">
          <span className="explore-market-name">{entry.name}</span>
          {entry.badge && <span className="explore-market-badge">{entry.badge}</span>}
        </span>
        <span className="explore-market-desc">{entry.description}</span>
      </span>

      {entry.install ? (
        <button
          type="button"
          className="explore-market-act"
          aria-label={entry.installLabel}
          onClick={(event) => {
            event.stopPropagation()
            entry.install?.()
          }}
        >
          <Icon name="plus" size="small" />
        </button>
      ) : (
        <span className="explore-market-act" aria-hidden="true">
          <Icon name="check" size="small" />
        </span>
      )}
    </div>
  )
}
