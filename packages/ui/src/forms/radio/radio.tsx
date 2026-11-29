/** @jsxImportSource react */
import { clsx } from "clsx"
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group"
import type { ComponentProps, ReactNode } from "react"
import "./radio.css"

export interface RadioGroupProps extends Omit<ComponentProps<typeof RadioGroupPrimitive.Root>, "className"> {
  label?: ReactNode
  description?: ReactNode
  hideLabel?: boolean
  className?: string
  classList?: Record<string, boolean | undefined>
}

/** A radio group with an optional label, description and error slot. */
export function RadioGroup({
  className,
  children,
  label,
  description,
  hideLabel,
  ...others
}: RadioGroupProps) {
  return (
    <RadioGroupPrimitive.Root {...others} data-component="radio-v2" className={clsx(className)}>
      {label ? (
        <label data-slot="radio-v2-label" className={clsx({ "sr-only": hideLabel })}>
          {label}
        </label>
      ) : null}
      {description ? <span data-slot="radio-v2-description">{description}</span> : null}
      <div data-slot="radio-v2-items">{children}</div>
      <span data-slot="radio-v2-error" />
    </RadioGroupPrimitive.Root>
  )
}

export interface RadioItemProps extends Omit<ComponentProps<typeof RadioGroupPrimitive.Item>, "value"> {
  value: string
  label: ReactNode
  description?: ReactNode
  hideLabel?: boolean
  className?: string
  classList?: Record<string, boolean | undefined>
}

/**
 * One option.
 *
 * Radix's `Item` is the whole row and carries the indicator inside it, so the
 * three nested Items the conversion produced collapse into one: the row, the
 * control with its indicator, and the text block.
 */
export function RadioItem({
  className,
  label,
  description,
  hideLabel,
  value,
  ...others
}: RadioItemProps) {
  return (
    <RadioGroupPrimitive.Item
      {...others}
      value={value}
      data-slot="radio-v2-item"
      className={clsx(className)}
    >
      <span data-slot="radio-v2-item-control-stack">
        <span data-slot="radio-v2-item-control">
          <RadioGroupPrimitive.Indicator data-slot="radio-v2-item-indicator" />
        </span>
      </span>
      <span data-slot="radio-v2-item-label" className={clsx({ "sr-only": hideLabel })}>
        <span data-slot="radio-v2-item-text">
          <span data-slot="radio-v2-item-label-text">{label}</span>
          {description ? <span data-slot="radio-v2-item-description">{description}</span> : null}
        </span>
      </span>
    </RadioGroupPrimitive.Item>
  )
}
