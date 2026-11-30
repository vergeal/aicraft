/** @jsxImportSource react */
import { Fragment, JSX, createContext, useContext, useEffect, useMemo, useRef, ReactNode } from "react"
import { Icon } from "@aicraft/ui/icon"
import { useResizeObserver } from "../../react"
import { MenuScroll } from "../../components/menu-scroll"
import { SelectionIndicator } from "../../components/selection-indicator"
import { TextInput } from "../text-input/text-input"
import { createTypeahead } from "../typeahead/controller"
import { searchListMove, searchListTarget } from "./navigation"
import "./search-list.css"
/** Attributes for a row's element: spread them, then override a handler to change what the pointer does. */
export type SearchListRow = {
  id: string
  role: "option"
  "aria-selected": boolean
  "data-slot": "search-list-row"
  "data-active": "" | undefined
  onMouseMove: (event: React.MouseEvent) => void
  onMouseDown: (event: React.MouseEvent) => void
  onClick: () => void
}

/** Attributes for the input of a field passed as `field`: spread them onto it. */
export type SearchListField = {
  role: "combobox"
  "aria-expanded": boolean
  "aria-autocomplete": "list"
  "aria-controls": string | undefined
  "aria-activedescendant": string | undefined
  onInput: (event: React.FormEvent<HTMLInputElement>) => void
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void
}
export type SearchListHandle<T> = {
  active: () => T | undefined
  setActive: (key: string | undefined) => void
}
const QueryContext = createContext("")

/**
 * A search field over sectioned results. Rows that share a `section` key list together under one header, which sticks
 * while its rows scroll beneath it until the next header pushes it away. The first row is active until the user picks
 * another: ↑/↓ wrap, ⌘ or ⌥ with ↑/↓ jump between sections, Home/End go to the ends, Enter selects and Escape closes.
 * A page can keep its own field through `field` and float the results beneath it with `popover`.
 */
export function SearchList<T>(props: {
  query: string
  onQuery: (query: string) => void
  placeholder: string
  /** The results' accessible name; the placeholder by default. */
  label?: string
  /** Controls after the field, such as icon buttons. */
  trailing?: JSX.Element
  /** A search field of the page's own in place of the built-in one. */
  field?: (field: SearchListField) => ReactNode
  /** Whether the results show. Closed, only the field remains and the list leaves keys to the page. On by default. */
  open?: boolean
  /** Float the results beneath the field on a raised surface, over what follows it. */
  popover?: boolean
  items: T[]
  itemKey: (item: T) => string
  section?: (item: T) => string
  /** Rows that show the same thing in two sections. ↑/↓ step past a copy, so the highlight always lands somewhere new. */
  same?: (a: T, b: T) => boolean
  /** A section's header, from its first row. */
  header?: (item: T) => ReactNode
  /** Shown in place of the rows when there are none. */
  empty: ReactNode
  /** A note beneath the rows, such as a hint that more results are hidden. */
  footer?: ReactNode
  /** Where the results start scrolled each time they mount, such as a position kept from an earlier visit. */
  scrollTop?: number
  onScroll?: (scrollTop: number) => void
  onSelect: (item: T) => void
  onActive?: (item: T | undefined) => void
  /** Runs before the list's own keys; call `preventDefault` to claim one. */
  onKeyDown?: (event: React.KeyboardEvent, active: T | undefined) => void
  onClose?: () => void
  ref?: (handle: SearchListHandle<T>) => void
  className?: string
  /** A row's contents. `item` is a getter because the same row element outlives the item object it shows while results
   * for one key replace each other. The caller renders the element and spreads `row` onto it, so the listbox has no
   * wrapper between itself and its options. */
  children: (item: () => T, row: SearchListRow) => ReactNode
}) {
  const open = props.open ?? true
  const viewport = useRef<HTMLDivElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const sectionOf = (item: T) => props.section?.(item) ?? ""
  // Sections in the order their first row arrives; rows then list section by section, which is also the arrow order.
  const groups = useMemo(() => {
    const all = new Map<string, T[]>()
    for (const item of props.items) {
      const section = sectionOf(item)
      const list = all.get(section)
      if (list) list.push(item)
      else all.set(section, [item])
    }
    return all
  }, [props.items])
  const rows = useMemo(() => [...groups.values()].flat(), [groups])
  const byKey = useMemo(() => new Map(rows.map((item) => [props.itemKey(item), item] as const)), [rows])
  const sectionKeys = [...groups.keys()]
  const typeahead = createTypeahead<T>({
    items: rows,
    key: (item) => props.itemKey(item),
    onSelect: (item) => props.onSelect(item),
    onClose: props.onClose ? () => props.onClose?.() : undefined,
  })
  const activeKey = typeahead.activeItem === undefined ? undefined : props.itemKey(typeahead.activeItem)
  const sections = useRef<{ top: number; bottom: number; header: number }[]>([])

  // The first row shows from the top, so its header is never hidden; any other row scrolls in only as far as needed.
  const reveal = () => {
    const item = typeahead.activeItem
    if (!viewport.current) return
    if (item === undefined || item === rows[0]) {
      viewport.current.scrollTo({ top: 0 })
      return
    }
    document.getElementById(typeahead.optionID(item))?.scrollIntoView({ block: "nearest" })
  }

  // Rows fade out where they run under the top header or past the bottom edge. Each fade reaches full strength once
  // 15 px is hidden, so it eases in with the scroll. The top fade follows the header over the topmost section and
  // measures what that section has hidden, so a header that pushes the last one away starts clear again. Sections are
  // measured when the list lays out, so scrolling only does arithmetic.
  const edges = () => {
    const element = viewport.current
    if (!element) return
    const scroll = element.scrollTop
    const strength = (hidden: number) => String(Math.min(1, Math.max(0, hidden / 15)))
    const current = sections.current.findLast((section) => section.top - scroll < section.header)

    // A stuck header sits at the top until its section's end pushes it up.
    const offset = current?.header
      ? Math.min(Math.max(current.top - scroll, 0) + current.header, current.bottom - scroll)
      : 0
    element.style.setProperty("--search-list-fade-offset", `${Math.max(0, offset)}px`)
    element.style.setProperty("--search-list-fade-top", strength(current ? scroll - current.top : 0))
    element.style.setProperty(
      "--search-list-fade-bottom",
      strength(element.scrollHeight - element.clientHeight - scroll),
    )
  }
  const measure = () => {
    const element = viewport.current
    if (!element) return
    const origin = element.getBoundingClientRect().top - element.scrollTop
    sections.current = [...element.querySelectorAll<HTMLElement>('[data-slot="search-list-section"]')].map((section) => {
      const rect = section.getBoundingClientRect()

      // A sticky header stays inside its section's content box, so the section's bottom padding is out of its reach.
      return {
        top: rect.top - origin,
        bottom: rect.bottom - origin - parseFloat(getComputedStyle(section).paddingBottom),
        header: section.querySelector<HTMLElement>('[data-slot="search-list-header"]')?.offsetHeight ?? 0,
      }
    })
    edges()
  }
  useResizeObserver(() => [viewport.current, results.current], measure, rows)
  // The activity notice follows the row's key, not the item object: results are rebuilt on every render, so depending
  // on the item re-announced the same row forever and sent an owner that stores the highlight into a loop.
  const announced = activeKey === undefined ? undefined : byKey.get(activeKey)
  useEffect(() => {
    props.onActive?.(announced)
  }, [activeKey])

  // A new query starts from the top. Results that arrive later for the same query bring a chosen row back into view,
  // but leave the list where the wheel put it while the first row is still the default.
  const revealed = useRef(props.query)
  useEffect(() => {
    const fresh = props.query !== revealed.current
    revealed.current = props.query
    if (!fresh && typeahead.activeItem === rows[0]) return
    const frame = requestAnimationFrame(reveal)
    return () => cancelAnimationFrame(frame)
  }, [rows])
  // A ref callback runs once per element in React, matching what Solid did with `ref`: the owner keeps the handle for
  // imperative access. Calling it during render is what React forbids, so it runs from an effect instead.
  const activeItem = useRef<T | undefined>(typeahead.activeItem)
  activeItem.current = typeahead.activeItem
  const handle = useRef<SearchListHandle<T>>({
    active: () => activeItem.current,
    setActive: typeahead.setActive,
  })
  useEffect(() => {
    props.ref?.(handle.current)
  }, [])
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    props.onKeyDown?.(event, typeahead.activeItem)
    if (event.defaultPrevented || !open) return
    const move = searchListMove(event.nativeEvent)
    if (!move) return typeahead.onKeyDown(event.nativeEvent)
    event.preventDefault()
    event.stopPropagation()
    const sections = rows.map(sectionOf)
    const active = typeahead.activeItem
    const from = active === undefined ? -1 : rows.indexOf(active)
    const step = (index: number): number => {
      const next = searchListTarget(sections, index, move)
      const copy = (move === "next" || move === "previous") && active !== undefined && next !== from
      return copy && props.same?.(rows[next]!, active) ? step(next) : next
    }
    const target = rows[step(from)]
    if (target === undefined) return
    typeahead.setActive(props.itemKey(target))
    reveal()
  }
  useEffect(() => {
    if (viewport.current && props.scrollTop) viewport.current.scrollTop = props.scrollTop
  }, [])
  const field: SearchListField = {
    role: "combobox",
    "aria-expanded": open,
    "aria-autocomplete": "list",
    "aria-controls": open ? typeahead.listID : undefined,
    "aria-activedescendant": open ? typeahead.activeID : undefined,
    onInput: (event) => {
      // A new query starts again from its first row.
      typeahead.setActive(undefined)
      props.onQuery(event.currentTarget.value)
    },
    onKeyDown,
  }
  const row = (key: string): SearchListRow => ({
    id: typeahead.optionID(byKey.get(key)!),
    role: "option",
    "aria-selected": activeKey === key,
    "data-slot": "search-list-row",
    "data-active": activeKey === key ? "" : undefined,
    onMouseMove: (event) => {
      // A static cursor must not take the active row while the keyboard scrolls rows beneath it.
      if (event.movementX !== 0 || event.movementY !== 0) typeahead.setActive(key)
    },
    // Focus stays in the field.
    onMouseDown: (event) => event.preventDefault(),
    onClick: () => props.onSelect(byKey.get(key)!),
  })
  return (
    <QueryContext.Provider value={props.query}>
      <div data-component="search-list" data-popover={props.popover ? "" : undefined} className={props.className}>
        {props.field ? (
          props.field(field)
        ) : (
          <div data-slot="search-list-search">
            <TextInput
              {...field}
              value={props.query}
              autoFocus
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              appearance="large"
              placeholder={props.placeholder}
              aria-label={props.placeholder}
              leadingIcon={<Icon name="magnifying-glass" />}
              trailing={props.trailing}
            />
          </div>
        )}
        <div data-slot="search-list-body" hidden={!open}>
          <MenuScroll
            data-slot="search-list-scroll"
            viewportRef={(element) => {
              viewport.current = element
            }}
            onScroll={(event) => {
              edges()
              props.onScroll?.(event.currentTarget.scrollTop)
            }}
          >
            <div data-slot="search-list-fade" aria-hidden="true" />
            <div
              ref={results}
              id={typeahead.listID}
              data-slot="search-list-results"
              role="listbox"
              hidden={rows.length === 0}
              aria-label={props.label ?? props.placeholder}
            >
              <SelectionIndicator
                container={() => results.current ?? undefined}
                selector={'[data-slot="search-list-row"][data-active]'}
                attribute="data-active"
              />
              {sectionKeys.map((section) => {
                const keys = (groups.get(section) ?? []).map(props.itemKey)
                const first = byKey.get(keys[0] ?? "")
                const header = props.header && first !== undefined ? props.header(first) : undefined
                const id = `${typeahead.listID}-section-${encodeURIComponent(section)}`
                return (
                  <div
                    key={section}
                    data-slot="search-list-section"
                    role="group"
                    aria-labelledby={header ? id : undefined}
                  >
                    {header && (
                      <div id={id} data-slot="search-list-header">
                        {header}
                      </div>
                    )}
                    {keys.map((key) => {
                      const item = byKey.get(key)
                      if (item === undefined) return null
                      const read = () => byKey.get(key) ?? item
                      return <Fragment key={key}>{props.children(read, row(key))}</Fragment>
                    })}
                  </div>
                )
              })}
            </div>
            {rows.length === 0 && <div data-slot="search-list-empty">{props.empty}</div>}
          </MenuScroll>
          {props.footer && <div data-slot="search-list-footer">{props.footer}</div>}
        </div>
      </div>
    </QueryContext.Provider>
  )
}

/** Text with its first match for the list's query marked. One mark per row keeps short queries from speckling the list. */
export function SearchHighlight(props: { text: string }) {
  const query = useContext(QueryContext)
  const needle = query.trim().toLowerCase()
  const haystack = props.text.toLowerCase()
  const at = needle ? haystack.indexOf(needle) : -1

  // Lower-casing a few scripts changes the length, and then offsets no longer line up with the text.
  if (at === -1 || haystack.length !== props.text.length) return props.text
  const end = at + needle.length
  return (
    <>
      {props.text.slice(0, at)}
      <mark data-slot="search-list-match">{props.text.slice(at, end)}</mark>
      {props.text.slice(end)}
    </>
  )
}
