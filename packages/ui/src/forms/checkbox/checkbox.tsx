/** @jsxImportSource react */
import { clsx } from "clsx"
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"
import type { ComponentProps, ReactNode } from "react"
import "./checkbox.css"
import "./checkbox-compact.css"

export interface CheckboxProps
  extends Omit<ComponentProps<typeof CheckboxPrimitive.Root>, "className" | "children"> {
  /** `compact` is the design system checkbox; `standard` keeps the legacy look. */
  appearance?: "standard" | "compact"
  /** The row's text. `children` is the same slot, kept because both spellings are in use. */
  label?: ReactNode
  /** Background of the compact control. */
  surface?: "base" | "layer-1"
  hideLabel?: boolean
  description?: ReactNode
  icon?: ReactNode
  className?: string
  children?: ReactNode
}

const CheckIcon = () => (
  <svg className="checkbox-v2-icon checkbox-v2-icon--check" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M3.53564 8.17857L6.39279 11.75L12.4642 4.25" stroke="currentColor" strokeWidth="1" />
  </svg>
)

const MinusIcon = () => (
  <svg className="checkbox-v2-icon checkbox-v2-icon--minus" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M4 8H12" stroke="currentColor" strokeWidth="1" />
  </svg>
)

const LegacyIcon = ({ children }: { children?: ReactNode }) => (
  <>
    {children ?? (
      <svg viewBox="0 0 12 12" fill="none" width="10" height="10" xmlns="http://www.w3.org/2000/svg">
        <path d="M3 7.17905L5.02703 8.85135L9 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
      </svg>
    )}
  </>
)

/**
 * A checkbox with an optional label and description.
 *
 * Radix supplies `Root` (the clickable row, which also carries the hidden
 * input) and `Indicator` (shown only when checked). The label, description and
 * error slots are plain elements because Radix has no parts for them, and the
 * stylesheet targets those slots by name.
 */
export function Checkbox({
  children,
  className,
  label,
  appearance = "standard",
  surface = "base",
  hideLabel,
  description,
  icon,
  ...others
}: CheckboxProps) {
  const text = children ?? label

  if (appearance === "compact")
    return (
      <CheckboxPrimitive.Root
        {...others}
        data-slot="checkbox-v2"
        data-surface={surface}
        className={clsx(className)}
      >
        <span data-slot="checkbox-v2-row">
          <span data-slot="checkbox-v2-control-stack">
            <CheckboxPrimitive.Indicator data-slot="checkbox-v2-control">
              <span data-slot="checkbox-v2-indicator">
                <CheckIcon />
                <MinusIcon />
              </span>
            </CheckboxPrimitive.Indicator>
          </span>
          <span data-slot="checkbox-v2-text">
            {text ? (
              <span data-slot="checkbox-v2-label" className={clsx({ "sr-only": hideLabel })}>
                {text}
              </span>
            ) : null}
            {description ? <span data-slot="checkbox-v2-description">{description}</span> : null}
          </span>
        </span>
        <span data-slot="checkbox-v2-error" />
      </CheckboxPrimitive.Root>
    )

  return (
    <CheckboxPrimitive.Root {...others} data-component="checkbox" className={clsx(className)}>
      <CheckboxPrimitive.Indicator data-slot="checkbox-checkbox-control">
        <span data-slot="checkbox-checkbox-indicator">
          <LegacyIcon>{icon}</LegacyIcon>
        </span>
      </CheckboxPrimitive.Indicator>
      <span data-slot="checkbox-checkbox-content">
        {text ? (
          <label data-slot="checkbox-checkbox-label" className={clsx({ "sr-only": hideLabel })}>
            {text}
          </label>
        ) : null}
        {description ? <span data-slot="checkbox-checkbox-description">{description}</span> : null}
        <span data-slot="checkbox-checkbox-error" />
      </span>
    </CheckboxPrimitive.Root>
  )
}
