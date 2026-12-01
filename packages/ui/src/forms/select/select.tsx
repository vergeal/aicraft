/** @jsxImportSource react */
import { clsx } from "clsx"
import * as SelectPrimitive from "@radix-ui/react-select"
import { useEffect, useMemo, useRef, type ReactNode } from "react"
import { MenuScroll } from "../../components/menu-scroll"
import "./select.css"

function groupOptions<T>(
  options: T[],
  groupBy?: (x: T) => string,
): {
  category: string
  options: T[]
}[] {
  if (!groupBy) return [{ category: "", options }]
  const map = new Map<string, T[]>()

  for (const opt of options) {
    const key = groupBy(opt)
    const arr = map.get(key)

    if (arr) arr.push(opt)
    else map.set(key, [opt])
  }

  return [...map.entries()].map(([category, opts]) => ({ category, options: opts }))
}

const ChevronDown = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M11 9.5L8 6.5L5 9.5" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const CheckSmall = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path
      d="M3.53564 8.17857L6.39279 11.75L12.4642 4.25"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

export interface SelectProps<T> {
  className?: string
  placeholder?: string
  options: T[]
  /** Selected option (single selection). */
  current?: T
  value?: (x: T) => string
  label?: (x: T) => string
  groupBy?: (x: T) => string
  onSelect?: (value: T | null) => void
  onOpenChange?: (open: boolean) => void
  onHighlight?: (value: T | undefined) => void | (() => void)
  invalid?: boolean
  numeric?: boolean
  /** `inline` is the borderless settings trigger; `small`, `base` and `large` are 24px, 28px and 32px input fields. */
  appearance?: "inline" | "small" | "base" | "large"
  /** Background surface of an input field; invisible gains a fill on hover. */
  surface?: "base" | "layer-1" | "invisible"
  disabled?: boolean
  children?: (item: T) => ReactNode
  valueClass?: string
  contentClass?: string
  /** Kobalte's placement vocabulary. Radix anchors the popper itself, so these are accepted and ignored. */
  placement?: string
  gutter?: number
  "aria-label"?: string
  "aria-labelledby"?: string
}

/**
 * A single-select list backed by Radix Select.
 *
 * Radix owns the popup, the keyboard model and the portalled positioning, so
 * the Kobalte-era scroll synchronization and portal wiring are gone: the
 * viewport scrolls itself and reports the highlighted item through
 * `onHighlight` while the menu is open.
 */
export function Select<T>({
  className,
  placeholder,
  options,
  current,
  value,
  label,
  groupBy,
  onSelect,
  onOpenChange,
  onHighlight,
  children,
  invalid,
  numeric,
  appearance = "inline",
  surface = "base",
  disabled,
  valueClass,
  contentClass,
  placement: _placement,
  gutter: _gutter,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: SelectProps<T> & { classList?: Record<string, boolean | undefined> }) {
  const grouped = useMemo(() => groupOptions(options, groupBy), [options, groupBy])
  const keyFor = (item: T) => (value ? value(item) : String(item))
  const cleanup = useRef<void | (() => void)>(undefined)
  const lastKey = useRef<string | undefined>(undefined)

  // The highlight callback hands back its own cleanup; the value is compared
  // by key so moving within the same row does not tear the work down.
  const move = (item: T | undefined) => {
    if (!onHighlight) return

    if (!item) {
      cleanup.current?.()
      cleanup.current = undefined
      lastKey.current = undefined

      return
    }

    const key = keyFor(item)

    if (lastKey.current === key) return
    cleanup.current?.()
    cleanup.current = onHighlight(item)
    lastKey.current = key
  }

  useEffect(
    () => () => {
      cleanup.current?.()
      cleanup.current = undefined
    },
    [],
  )

  const selected = current === undefined ? undefined : keyFor(current)

  return (
    <SelectPrimitive.Root
      value={selected}
      disabled={disabled}
      onOpenChange={(open) => {
        onOpenChange?.(open)

        if (!open) move(undefined)
      }}
      onValueChange={(next) => {
        const item = options.find((option) => keyFor(option) === next)
        onSelect?.(item ?? null)
      }}
    >
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-component="select-v2"
        data-appearance={appearance}
        data-surface={appearance !== "inline" ? surface : undefined}
        data-invalid={invalid ? "" : undefined}
        data-numeric={numeric ? "" : undefined}
        data-disabled={disabled ? "" : undefined}
        className={clsx(className)}
      >
        <div data-slot="select-v2-value">
          <SelectPrimitive.Value placeholder={placeholder}>
            {current === undefined
              ? (placeholder ?? null)
              : (label?.(current) ?? (current != null ? String(current) : ""))}
          </SelectPrimitive.Value>
        </div>
        <span data-slot="select-v2-chevron" aria-hidden="true">
          <ChevronDown />
        </span>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content className={clsx(contentClass)} data-component="menu-v2" position="popper" sideOffset={4}>
          <MenuScroll>
            <SelectPrimitive.Viewport data-slot="select-v2-listbox">
              {grouped.map((group) => {
                const items = group.options.map((option) => {
                  const key = keyFor(option)

                  return (
                    <SelectPrimitive.Item
                      key={key}
                      value={key}
                      data-component="menu-v2-item"
                      className="menu-v2-item"
                      onPointerMove={() => move(option)}
                      onFocus={() => move(option)}
                    >
                      <span data-slot="menu-v2-item-content">{children ? children(option) : (label?.(option) ?? String(option))}</span>
                      <SelectPrimitive.ItemIndicator>
                        <CheckSmall />
                      </SelectPrimitive.ItemIndicator>
                    </SelectPrimitive.Item>
                  )
                })

                if (!group.category) return items

                return (
                  <SelectPrimitive.Group key={group.category}>
                    <SelectPrimitive.Label className="menu-v2-group-label">{group.category}</SelectPrimitive.Label>
                    {items}
                  </SelectPrimitive.Group>
                )
              })}
            </SelectPrimitive.Viewport>
          </MenuScroll>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}
