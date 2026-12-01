/** @jsxImportSource react */
import { clsx } from "clsx"
import { JSX, KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useRef, useState } from "react"
import { FilteredListProps, useFilteredList } from "@aicraft/ui/hooks"
import { listActive, listScrollTarget } from "../hooks/list-machine"
import { useI18n } from "../context/i18n"
import { Icon, type IconProps } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { TextField } from "./text-field"
function findByKey(container: HTMLElement, key: string) {
  const nodes = container.querySelectorAll<HTMLElement>('[data-slot="list-item"][data-key]')
  for (const node of nodes) {
    if (node.getAttribute("data-key") === key) return node
  }
}
export interface ListSearchProps {
  placeholder?: string
  autofocus?: boolean
  hideIcon?: boolean
  class?: string
  action?: JSX.Element
}
export interface ListAddProps {
  class?: string
  render: () => JSX.Element
}
export interface ListProps<T> extends FilteredListProps<T> {
  class?: string
  children: (item: T) => JSX.Element
  emptyMessage?: string
  loadingMessage?: string
  onKeyEvent?: (event: ReactKeyboardEvent<HTMLElement>, item: T | undefined) => void
  onMove?: (item: T | undefined) => void
  activeIcon?: IconProps["name"]
  search?: ListSearchProps | boolean
  itemWrapper?: (item: T, node: JSX.Element) => JSX.Element
  divider?: boolean
  add?: ListAddProps
  groupHeader?: (group: { category: string; items: T[] }) => JSX.Element
}
export interface ListRef {
  onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void
  setScrollRef: (el: HTMLDivElement | undefined) => void
  setFilter: (value: string) => void
}
export function List<T>(
  props: ListProps<T> & {
    ref?: (ref: ListRef) => void
  },
) {
  const i18n = useI18n()
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null)
  const [scrollRef, setScrollRef] = useState<HTMLDivElement>()
  const scrollElement = useRef<HTMLDivElement>(null)
  // A callback ref must keep one identity: React detaches a changed one by calling it with null before attaching the
  // next, and that detach's `setScrollRef(undefined)` re-rendered the list on every render.
  const attachScroll = useCallback((element: HTMLDivElement | null) => {
    scrollElement.current = element
    // A detach only means this element is leaving; writing state for it re-rendered the list being removed.
    if (element) setScrollRef(element)
  }, [])
  const scrollIntoView = (container: HTMLDivElement, node: HTMLElement, block: "center" | "nearest") => {
    const containerRect = container.getBoundingClientRect()
    const nodeRect = node.getBoundingClientRect()
    const top = nodeRect.top - containerRect.top + container.scrollTop
    const bottom = top + nodeRect.height
    const viewTop = container.scrollTop
    const viewBottom = viewTop + container.clientHeight
    const target =
      block === "center"
        ? top - container.clientHeight / 2 + nodeRect.height / 2
        : top < viewTop
          ? top
          : bottom > viewBottom
            ? bottom - container.clientHeight
            : viewTop
    const max = Math.max(0, container.scrollHeight - container.clientHeight)
    container.scrollTop = Math.max(0, Math.min(target, max))
  }
  const list = useFilteredList<T>(props)
  const keys = list.state.keys
  const highlight = list.state.highlight
  const searchProps = props.search && props.search !== true ? props.search : {}
  const addProps = props.add
  const showAdd = !!addProps
  useEffect(() => {
    scrollElement.current?.scrollTo(0, 0)
  }, [list.filter])
  useEffect(() => {
    const target = listScrollTarget({ keys, highlight })
    const scroll = scrollElement.current
    if (!scroll || target.type === "none") return
    if (target.type === "top") return scroll.scrollTo(0, 0)
    const element = findByKey(scroll, target.key)
    if (element) scrollIntoView(scroll, element, "center")
  }, [keys, highlight, scrollRef])
  const activeItem = listActive(list.state)?.item
  useEffect(() => {
    props.onMove?.(activeItem)
  }, [activeItem])
  const handleKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape") props.onKeyEvent?.(e, activeItem)
    list.onKeyDown(e.nativeEvent, {
      search: !!props.search,
      claimed: e.key === "Escape" || e.defaultPrevented,
    })
  }
  props.ref?.({
    onKeyDown: handleKey,
    setScrollRef,
    // Forces a reload even when the value is unchanged, for programmatic changes like Tab completion.
    setFilter: (value) =>
      list.dispatch({
        type: "query.change",
        value,
        force: true,
      }),
  })
  const renderAdd = () => {
    if (!addProps) return null
    return (
      <div data-slot="list-item-add" className={clsx({ [addProps.class ?? ""]: !!addProps.class })}>
        {addProps.render()}
      </div>
    )
  }
  const emptyMessage = () => {
    if (list.grouped.loading) return props.loadingMessage ?? i18n.t("ui.list.loading")
    if (props.emptyMessage) return props.emptyMessage
    const query = list.filter
    if (!query) return i18n.t("ui.list.empty")
    const suffix = i18n.t("ui.list.emptyWithFilter.suffix")
    return (
      <>
        <span>{i18n.t("ui.list.emptyWithFilter.prefix")}</span>
        <span data-slot="list-filter">&quot;{query}&quot;</span>
        {suffix && <span>{suffix}</span>}
      </>
    )
  }
  return (
    <div data-component="list" className={clsx({ [props.class ?? ""]: !!props.class })}>
      {!!props.search && (
        <div data-slot="list-search-wrapper">
          <div
            data-slot="list-search"
            className={clsx({ [searchProps.class ?? ""]: !!searchProps.class })}
            onPointerDown={(event) => {
              const container = event.currentTarget
              if (!(container instanceof HTMLElement)) return
              const node = container.querySelector("input, textarea")
              const input =
                node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement ? node : inputRef.current
              input?.focus()

              // Prevent global listeners (e.g. dnd sensors) from cancelling focus.
              event.stopPropagation()
            }}
          >
            <div data-slot="list-search-container">
              {!searchProps.hideIcon && <Icon name="magnifying-glass" />}
              <TextField
                autoFocus={searchProps.autofocus}
                variant="ghost"
                data-slot="list-search-input"
                type="text"
                ref={inputRef}
                value={list.filter}
                onChange={(value) => list.onInput(value)}
                onKeyDown={handleKey}
                placeholder={searchProps.placeholder}
                spellCheck={false}
                autoCorrect="off"
                autoComplete="off"
                autoCapitalize="off"
              />
            </div>
            {list.filter && (
              <IconButton
                icon={<Icon name="circle-x" />}
                variant="ghost"
                onClick={() => {
                  list.clear()
                  queueMicrotask(() => inputRef.current?.focus())
                }}
                aria-label={i18n.t("ui.list.clearFilter")}
              />
            )}
          </div>
          {searchProps.action}
        </div>
      )}
      <div
        ref={attachScroll}
        data-slot="list-scroll"
      >
        {list.flat.length > 0 || showAdd ? (
          <>
            {list.grouped.latest.map((group, groupIndex) => {
              const isLastGroup = groupIndex === list.grouped.latest.length - 1
              return (
                <div data-slot="list-group" key={group.category || groupIndex}>
                  {group.category && (
                    <GroupHeader
                      group={group}
                      scroll={scrollElement.current}
                      render={props.groupHeader}
                    />
                  )}
                  <div data-slot="list-items">
                    {group.items.map((item, i) => {
                      const node = (
                        <button
                          key={props.key(item)}
                          data-slot="list-item"
                          data-key={props.key(item)}
                          data-active={props.key(item) === list.active}
                          data-selected={item === props.current}
                          onClick={() => props.onSelect?.(item, i)}
                          onKeyDown={handleKey}
                          type="button"
                          onMouseMove={(event) =>
                            list.dispatch({
                              type: "pointer.move",
                              key: props.key(item),
                              moved: event.movementX !== 0 || event.movementY !== 0,
                            })
                          }
                          onMouseLeave={() =>
                            list.dispatch({
                              type: "pointer.leave",
                            })
                          }
                        >
                          {props.children(item)}
                          {item === props.current && (
                            <span data-slot="list-item-selected-icon">
                              <Icon name="check-small" />
                            </span>
                          )}
                          {props.activeIcon && (
                            <span data-slot="list-item-active-icon">
                              <Icon name={props.activeIcon} />
                            </span>
                          )}
                          {props.divider && (i !== group.items.length - 1 || (showAdd && isLastGroup)) && (
                            <span data-slot="list-item-divider" />
                          )}
                        </button>
                      )
                      if (props.itemWrapper) return props.itemWrapper(item, node)
                      return node
                    })}
                    {showAdd && isLastGroup && renderAdd()}
                  </div>
                </div>
              )
            })}
            {list.grouped.latest.length === 0 && showAdd && (
              <div data-slot="list-group">
                <div data-slot="list-items">{renderAdd()}</div>
              </div>
            )}
          </>
        ) : (
          <div data-slot="list-empty-state">
            <div data-slot="list-message">{emptyMessage()}</div>
          </div>
        )}
      </div>
    </div>
  )
}

/** A sticky group heading: `data-stuck` once the scrolled content has moved past it. */
function GroupHeader<T>(props: {
  group: { category: string; items: T[] }
  scroll: HTMLDivElement | null
  render?: (group: { category: string; items: T[] }) => JSX.Element
}) {
  const header = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const scroll = props.scroll
    const node = header.current
    if (!scroll || !node) return
    const handler = () => {
      const rect = node.getBoundingClientRect()
      const scrollRect = scroll.getBoundingClientRect()
      setStuck(rect.top <= scrollRect.top + 1 && scroll.scrollTop > 0)
    }
    scroll.addEventListener("scroll", handler, { passive: true })
    handler()
    return () => scroll.removeEventListener("scroll", handler)
  }, [props.scroll])
  return (
    <div data-slot="list-header" data-stuck={stuck} ref={header}>
      {props.render?.(props.group) ?? props.group.category}
    </div>
  )
}
