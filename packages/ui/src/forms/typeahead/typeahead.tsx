/** @jsxImportSource react */
import { clsx } from "clsx"
import { JSX, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Icon } from "@aicraft/ui/icon"
import { abort } from "@aicraft/util/abort"
import { useI18n } from "../../context/i18n"
import { useResizeObserver } from "../../react"
import { Loader } from "../../feedback/loader/loader"
import { MenuScroll } from "../../components/menu-scroll"
import { SelectionIndicator } from "../../components/selection-indicator"
import { createTypeahead } from "./controller"
export { createTypeahead } from "./controller"

/** A search field over results from `source` that keeps rows on screen while a query is pending. */
export function Typeahead<T>(props: {
  source: (query: string, signal: AbortSignal) => Promise<T[]>
  /** Preloaded opening results, including a failed request that the user can retry. */
  initial?: {
    items: T[]
    failed?: boolean
  }
  /** Narrows earlier results while the request for the current query is pending. */
  match: (item: T, query: string) => boolean
  /** `key` is reserved by React, so the identity accessor is named for what it returns. */
  itemKey: (item: T) => string
  /** Milliseconds a typed query waits before it reaches the source. */
  delay: number
  placeholder: string
  emptyLabel: string
  retryLabel: string
  /** Key of the current value. */
  selected?: string
  onSelect: (item: T) => void
  children: (item: T) => JSX.Element
}) {
  const i18n = useI18n()
  const [query, setQuery] = useState("")
  const [searched, setSearched] = useState(false)
  const [answered, setAnswered] = useState<string | undefined>(() => (props.initial ? "" : undefined))
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const cache = useRef(new Map<string, T[]>())
  const request = useRef<AbortController | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const resultsElement = useRef<HTMLDivElement>(null)
  const trimmed = query.trim()
  useEffect(() => {
    return () => abort(request.current)
  }, [])
  // The parent owns the opening list, so a refresh reaches an open panel without remounting the input.
  const opening = trimmed ? undefined : props.initial
  const failedNow = opening ? opening.failed : failed
  const pending = loading || answered !== trimmed
  const search = (next: string) => {
    abort(request.current)
    const hit = cache.current.get(next)
    if (hit) {
      setAnswered(next)
      setFailed(false)
      setLoading(false)
      return
    }
    const current = new AbortController()
    request.current = current
    setLoading(true)
    props.source(next, current.signal).then(
      (items) => {
        if (current.signal.aborted) return
        cache.current.set(next, items)
        setAnswered(next)
        setFailed(false)
        setLoading(false)
      },
      () => {
        if (current.signal.aborted) return
        setAnswered(next)
        setFailed(true)
        setLoading(false)
      },
    )
  }

  // A cached or empty query answers at once; a typed one waits, and the request it supersedes is aborted.
  useEffect(() => {
    const next = query.trim()
    if (!next || cache.current.has(next)) {
      search(next)
      return
    }
    abort(request.current)
    const timer = setTimeout(() => search(next), props.delay)
    return () => clearTimeout(timer)
  }, [query, props.delay])

  // Narrow visible rows while pending; broadening waits for a cached or server answer, avoiding speculative rows flashing.
  const results = useMemo(() => {
    const preloaded = opening
    if (preloaded) return { items: preloaded.failed ? [] : preloaded.items, stale: false }
    if (answered === trimmed && failed) return { items: [], stale: false }
    const cached = cache.current.get(trimmed) ?? []
    if (cache.current.has(trimmed) || cached.length > 0) return { items: cached, stale: false }
    return { items: [], stale: false }
  }, [opening, trimmed, answered, failed])
  const animateHeight = searched && results.items.length > 0
  const typeahead = createTypeahead<T>({
    items: results.items,
    key: (item) => props.itemKey(item),
    stale: results.stale,
    onSelect: (item) => props.onSelect(item),
  })
  useEffect(() => {
    if (typeahead.activeID) document.getElementById(typeahead.activeID)?.scrollIntoView({ block: "nearest" })
  }, [typeahead.activeID])
  // Lay the results out at their measured height, so the panel animates between sizes instead of jumping.
  useResizeObserver(
    () => [resultsElement.current],
    () => {
      const element = resultsElement.current
      if (!element) return
      element.parentElement?.style.setProperty("height", `${element.getBoundingClientRect().height}px`)
    },
  )
  const clear = useCallback(() => {
    setQuery("")
    input.current?.focus()
  }, [])
  return (
    <div className="flex min-w-0 flex-col text-[15px] font-[400] leading-text-compact tracking-[-0.04px] text-v2-text-text-base">
      <div className="flex h-8 shrink-0 items-center gap-2 ps-3 pe-2">
        {/* The loader shares the glyph's slot and fades in only for requests slower than 150 ms. */}
        <span
          data-pending={pending ? "" : undefined}
          aria-hidden="true"
          className="group grid size-3.5 shrink-0 place-items-center text-v2-icon-icon-muted *:[grid-area:1/1] *:transition-opacity *:duration-150 data-[pending]:*:delay-150"
        >
          <Icon name="magnifying-glass" size="small" className="group-data-[pending]:opacity-0" />
          <Loader className="size-3 opacity-0 group-data-[pending]:opacity-100" />
        </span>
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls={typeahead.listID}
          aria-autocomplete="list"
          aria-busy={pending}
          aria-activedescendant={typeahead.activeID}
          aria-label={props.placeholder}
          placeholder={props.placeholder}
          value={query}
          autoComplete="off"
          spellCheck={false}
          className="h-8 min-w-0 flex-1 outline-none placeholder:text-v2-text-text-faint"
          onInput={(event) => {
            setQuery(event.currentTarget.value)
            setSearched(true)
          }}
          onKeyDown={(event) => typeahead.onKeyDown(event.nativeEvent)}
        />
        {query && (
          <button
            type="button"
            aria-label={i18n.t("ui.list.clearFilter")}
            className="flex size-5 shrink-0 items-center justify-center rounded-sm text-v2-icon-icon-faint outline-none hover:text-v2-icon-icon-base focus-visible:text-v2-icon-icon-base"
            onPointerDown={(event) => event.preventDefault()}
            onClick={clear}
          >
            <Icon name="circle-xmark" size="small" />
          </button>
        )}
      </div>
      <div aria-hidden="true" className="h-[0.5px] shrink-0 bg-v2-border-border-base" />
      {/* Initial results and the empty state snap into place; other search resizing animates. */}
      <div
        className={clsx(
          "overflow-hidden duration-[200ms] ease-[cubic-bezier(0.645,0.045,0.355,1)] motion-reduce:transition-none",
          { "transition-[height]": animateHeight, "transition-none": !animateHeight },
        )}
      >
        <div ref={resultsElement}>
          <MenuScroll
            id={typeahead.listID}
            role="listbox"
            viewportClass="relative p-1"
            viewportRef={(element) => {
              viewport.current = element
            }}
            className={clsx("max-h-56", { hidden: results.items.length === 0 })}
          >
            <SelectionIndicator
              className="rounded-sm"
              container={() => viewport.current ?? undefined}
              selector={'[role="option"][aria-selected="true"]'}
              attribute="aria-selected"
            />
            {results.items.map((item) => (
              <div
                key={typeahead.optionID(item)}
                id={typeahead.optionID(item)}
                role="option"
                aria-selected={typeahead.activeItem === item}
                aria-current={props.selected === props.itemKey(item) ? "true" : undefined}
                className={clsx(
                  "flex h-7 min-w-0 cursor-default select-none items-center gap-2 rounded-sm px-2 transition-opacity duration-150",
                  { "opacity-50": results.stale },
                )}
                onMouseMove={(event) => {
                  // A static cursor must not steal the active row while the keyboard scrolls the list.
                  if (event.movementX !== 0 || event.movementY !== 0) typeahead.setActive(props.itemKey(item))
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => props.onSelect(item)}
              >
                {props.children(item)}
                {props.selected === props.itemKey(item) && (
                  <Icon name="check" size="small" className="ms-auto shrink-0 text-v2-icon-icon-muted" />
                )}
              </div>
            ))}
          </MenuScroll>
          {/* Stays mounted while a retry or a newer query is pending, so the list never collapses to nothing. */}
          {results.items.length === 0 && (
            <div
              className={clsx("mx-1 flex h-9 items-center px-2 py-1 text-v2-text-text-faint", {
                invisible: answered === undefined,
              })}
            >
              {failedNow ? (
                <button
                  type="button"
                  className="-mx-2 flex h-7 flex-1 items-center rounded-sm px-2 text-start text-v2-text-text-base outline-none hover:bg-v2-overlay-simple-overlay-hover focus-visible:bg-v2-overlay-simple-overlay-hover"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => search(trimmed)}
                >
                  {props.retryLabel}
                </button>
              ) : (
                props.emptyLabel
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
