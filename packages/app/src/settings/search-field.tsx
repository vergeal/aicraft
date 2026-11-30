/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { useResizeObserver } from "@aicraft/ui/react"
import { Icon } from "@aicraft/ui/icon"
import { TextInput } from "@aicraft/ui/text-input"
import "@/settings/search.css"

export function SettingsSearchField(props: {
  value: string
  placeholder: string
  active: boolean
  onInput: (value: string) => void
}) {
  const [overflow, setOverflow] = useState({ start: false, end: false })
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  const updateOverflow = () => {
    const element = input.current
    if (!element) return
    const offset = Math.abs(element.scrollLeft)
    setOverflow({
      start: offset > 1,
      end: element.scrollWidth - element.clientWidth - offset > 1,
    })
  }

  // The start and end fades follow the text the reader has scrolled to.
  useEffect(updateOverflow, [props.value])

  useResizeObserver(() => [input.current], updateOverflow)

  // Typing anywhere on the page focuses the field: it is the page's one filter.
  useEffect(() => {
    const screen = root.current?.closest<HTMLElement>(".settings-screen")
    if (!screen) return
    const listen = (event: KeyboardEvent) => {
      if (
        !props.active ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.key.length !== 1 ||
        !event.key.trim() ||
        (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable=true]"))
      )
        return
      event.preventDefault()
      event.stopPropagation()
      const value = `${props.value}${event.key}`
      props.onInput(value)
      const element = input.current
      element?.focus({ preventScroll: true })
      queueMicrotask(() => element?.setSelectionRange(value.length, value.length))
    }
    screen.addEventListener("keydown", listen)
    return () => screen.removeEventListener("keydown", listen)
  }, [props.active, props.value, props.onInput])

  const clear = () => {
    props.onInput("")
    input.current?.focus({ preventScroll: true })
  }

  return (
    <div ref={root} className="settings-tab-search settings-filter-search" data-component="settings-filter-search">
      <TextInput
        ref={(element) => {
          input.current = element
        }}
        type="search"
        appearance="base"
        leadingIcon={<Icon name="magnifying-glass" size="small" />}
        value={props.value}
        data-overflow-start={overflow.start}
        data-overflow-end={overflow.end}
        onScroll={updateOverflow}
        onInput={(event) => props.onInput(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          if (props.value) {
            clear()
            return
          }
          event.currentTarget.blur()
          event.currentTarget.closest<HTMLElement>(".settings-screen")?.focus({ preventScroll: true })
        }}
        placeholder={props.placeholder}
        aria-label={props.placeholder}
        showClearButton={!!props.value}
        clearIcon="circle-xmark"
        onClearClick={clear}
        spellCheck={false}
        autoCorrect="off"
        autoComplete="off"
        autoCapitalize="off"
      />
    </div>
  )
}
