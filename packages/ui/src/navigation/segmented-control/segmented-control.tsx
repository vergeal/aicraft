/** @jsxImportSource react */
import { clsx } from "clsx"
import {
  ComponentProps,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { ParentProps } from "../../react"
import { prefersReducedMotion } from "../../motion"
import "./segmented-control.css"
type OnChange = (value: string | null) => void
/** The curve of a trip between segments: no bounce, so the pill settles where it lands. */
export const SEGMENTED_CONTROL_SPRING = {
  duration: 150,
  easing: "cubic-bezier(0.22, 1, 0.36, 1)",
} as const
type SegmentedControlContextValue = {
  selected: string | null
  groupDisabled: boolean
  select: (value: string) => void
  clearIfAllowed: (value: string) => void
  focusNext: (from: HTMLButtonElement, direction: 1 | -1) => void
  registerItem: (value: string, el: HTMLButtonElement) => () => void
}
const SegmentedControlContext = createContext<SegmentedControlContextValue | undefined>(undefined)
function useSegmentedControlContext() {
  const ctx = useContext(SegmentedControlContext)
  if (!ctx) throw new Error("SegmentedControlItem must be used inside SegmentedControl")
  return ctx
}
export type OffsetElement = {
  offsetLeft: number
  offsetWidth: number
  offsetParent: Element | OffsetElement | null
  getBoundingClientRect: () => {
    left: number
  }
}
function isOffsetElement(node: Element | OffsetElement | null): node is OffsetElement {
  return node !== null && "offsetLeft" in node && "offsetParent" in node
}
export function measureOffset(root: OffsetElement, button: OffsetElement) {
  let offset = 0
  let node: OffsetElement | null = button
  while (node && node !== root) {
    offset += node.offsetLeft
    node = isOffsetElement(node.offsetParent) ? node.offsetParent : null
  }
  if (node !== root) offset = button.getBoundingClientRect().left - root.getBoundingClientRect().left
  return {
    x: offset,
    width: button.offsetWidth,
  }
}
export type SegmentedControlProps = Omit<ComponentProps<"div">, "onChange"> &
  ParentProps<{
    /** Selected value when controlled (including `null` when empty). Omit `value` for an uncontrolled control. */
    value?: string | null
    /** Initial value when uncontrolled. */
    defaultValue?: string
    onChange?: OnChange
    /** When true, clicking the active segment clears selection (`onChange(null)`). Default false. */
    allowDeselect?: boolean
    disabled?: boolean
    /** How long the indicator pill takes to travel, in milliseconds. */
    transition?: { duration: number; easing: string }
  }>
export function SegmentedControl({
  className,
  children,
  value,
  defaultValue,
  onChange,
  allowDeselect = false,
  disabled = false,
  transition,
  ref,
  ...rest
}: SegmentedControlProps) {
  const controlled = value !== undefined
  const [internal, setInternal] = useState<string | null>(defaultValue ?? null)
  const selected = controlled ? (value ?? null) : internal
  const [ready, setReady] = useState(false)
  const [box, setBox] = useState({ x: 0, width: 0 })
  const [animate, setAnimate] = useState(false)
  const rootEl = useRef<HTMLDivElement>(null)
  const items = useRef(new Map<string, HTMLButtonElement>())
  const observer = useRef<ResizeObserver | undefined>(undefined)
  const lastSelected = useRef<string | null>(null)

  const sync = () => {
    const root = rootEl.current
    const current = selected
    const button = current !== null ? items.current.get(current) : undefined
    if (!root || !button) {
      setReady(false)
      return
    }
    const next = measureOffset(root, button)
    if (next.width === 0) return
    // The layout effect measures after every commit, and writing a fresh object here — even one with the same
    // numbers — scheduled another commit from the layout phase, which React runs synchronously for the whole tree.
    // A measurement that agrees with the box already on screen has nothing to say.
    setBox(previous => (previous.x === next.x && previous.width === next.width ? previous : next))
    setReady(true)
  }

  // Measuring has to happen after layout, so the first position does not flash from the corner.
  useLayoutEffect(() => {
    sync()
  }, [selected])

  useEffect(() => {
    const shouldAnimate =
      ready && lastSelected.current !== null && selected !== null && selected !== lastSelected.current
    lastSelected.current = selected
    if (!shouldAnimate || prefersReducedMotion()) {
      setAnimate(false)
      return
    }
    setAnimate(true)
    const timer = setTimeout(() => setAnimate(false), (transition ?? SEGMENTED_CONTROL_SPRING).duration)
    return () => clearTimeout(timer)
  }, [ready, selected, transition])

  useEffect(() => {
    if (!("ResizeObserver" in globalThis)) return
    const root = rootEl.current
    if (!root) return
    const sizes = new ResizeObserver(sync)
    observer.current = sizes
    sizes.observe(root)
    return () => {
      sizes.disconnect()
      observer.current = undefined
    }
  }, [])

  const setSelected = (next: string | null) => {
    if (!controlled) setInternal(next)
    onChange?.(next)
  }
  const select = (next: string) => setSelected(next)
  const clearIfAllowed = (next: string) => {
    if (!allowDeselect || selected !== next) return
    setSelected(null)
  }
  const focusNext = (from: HTMLButtonElement, direction: 1 | -1) => {
    const root = from.closest(`[data-slot="segmented-control-v2"]`)
    if (!root) return
    const buttons = Array.from(
      root.querySelectorAll<HTMLButtonElement>(`button[data-slot="segmented-control-v2-item"]`),
    ).filter((b) => !b.disabled)
    const i = buttons.indexOf(from)
    buttons[i + direction]?.focus()
  }
  const registerItem = useCallback((key: string, el: HTMLButtonElement) => {
    items.current.set(key, el)
    observer.current?.observe(el)
    return () => {
      if (items.current.get(key) === el) items.current.delete(key)
      observer.current?.unobserve(el)
    }
  }, [])
  const ctx: SegmentedControlContextValue = {
    selected,
    groupDisabled: disabled,
    select,
    clearIfAllowed,
    focusNext,
    registerItem,
  }
  const curve = transition ?? SEGMENTED_CONTROL_SPRING
  return (
    <SegmentedControlContext.Provider value={ctx}>
      <div
        {...rest}
        ref={(element) => {
          rootEl.current = element
          const r = ref
          if (r instanceof Function) r(element)
        }}
        role="group"
        data-component="segmented-control-v2"
        data-slot="segmented-control-v2"
        data-ready={ready ? "" : undefined}
        className={clsx(className)}
      >
        {ready && selected !== null && (
          <span
            data-slot="segmented-control-v2-indicator"
            aria-hidden="true"
            style={{
              transform: `translateX(${box.x}px)`,
              width: box.width,
              transition: animate ? `transform ${curve.duration}ms ${curve.easing}, width ${curve.duration}ms ${curve.easing}` : "none",
            }}
          />
        )}
        {children}
      </div>
    </SegmentedControlContext.Provider>
  )
}
export type SegmentedControlItemProps = Omit<ComponentProps<"button">, "type"> &
  ParentProps<{
    value: string
  }>
export function SegmentedControlItem({
  className,
  children,
  value,
  disabled = false,
  onClick,
  onKeyDown,
  ref,
  ...rest
}: SegmentedControlItemProps) {
  const ctx = useSegmentedControlContext()
  const buttonEl = useRef<HTMLButtonElement | null>(null)
  const id = useId()
  const { registerItem } = ctx
  useEffect(() => {
    const element = buttonEl.current
    if (!element) return
    return registerItem(value, element)
  }, [registerItem, value])
  const pressed = ctx.selected === value
  const inert = ctx.groupDisabled || !!disabled
  return (
    <button
      {...rest}
      key={id}
      ref={(element) => {
        buttonEl.current = element
        const r = ref
        if (r instanceof Function) r(element)
      }}
      type="button"
      data-slot="segmented-control-v2-item"
      data-pressed={pressed ? "" : undefined}
      aria-pressed={pressed}
      disabled={inert}
      className={clsx(className)}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented || inert) return
        if (pressed) {
          ctx.clearIfAllowed(value)
          return
        }
        ctx.select(value)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented || inert) return
        const t = event.currentTarget
        const horizontal = t.closest(`[data-slot="segmented-control-v2"]`)?.matches(":dir(rtl)") ? -1 : 1
        if (event.key === "ArrowRight") {
          event.preventDefault()
          ctx.focusNext(t, horizontal)
          return
        }
        if (event.key === "ArrowLeft") {
          event.preventDefault()
          ctx.focusNext(t, horizontal === 1 ? -1 : 1)
          return
        }
        if (event.key === "Home") {
          event.preventDefault()
          t.closest(`[data-slot="segmented-control-v2"]`)
            ?.querySelector<HTMLButtonElement>(`button[data-slot="segmented-control-v2-item"]:not(:disabled)`)
            ?.focus()
          return
        }
        if (event.key === "End") {
          event.preventDefault()
          const buttons = t
            .closest(`[data-slot="segmented-control-v2"]`)
            ?.querySelectorAll<HTMLButtonElement>(`button[data-slot="segmented-control-v2-item"]:not(:disabled)`)
          buttons?.[buttons.length - 1]?.focus()
        }
      }}
    >
      <span data-slot="segmented-control-v2-item-label">{children}</span>
    </button>
  )
}
