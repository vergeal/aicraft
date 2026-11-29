/** @jsxImportSource react */
import { clsx } from "clsx"
import * as RadioGroup from "@radix-ui/react-radio-group"
import { JSX } from "react"
import { ComponentProps } from "react"
import { ParentProps } from "@aicraft/ui/react"
export interface RadioGroupProps extends ParentProps<ComponentProps<typeof Root>> {
  label?: JSX.Element
  description?: JSX.Element
  hideLabel?: boolean
}
export function RadioGroup({
  className,
  classList,
  children,
  label,
  description,
  hideLabel,
  ...others
}: RadioGroupProps) {
  return (
    <RadioGroup.Root
      {...others}
      data-component="radio-v2"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {label && (
        <Label
          data-slot="radio-v2-label"
          className={clsx({
            "sr-only": hideLabel,
          })}
        >
          {label}
        </Label>
      )}
      {description && <Description data-slot="radio-v2-description">{description}</Description>}
      <div data-slot="radio-v2-items">{children}</div>
      <ErrorMessage data-slot="radio-v2-error" />
    </RadioGroup.Root>
  )
}
export interface RadioItemProps extends ComponentProps<typeof Item> {
  label: JSX.Element
  description?: JSX.Element
  hideLabel?: boolean
}
export function RadioItem({ className, classList, label, description, hideLabel, ...others }: RadioItemProps) {
  return (
    <RadioGroup.Item
      {...others}
      data-slot="radio-v2-item"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      <RadioGroup.Item data-slot="radio-v2-item-input" />
      <div data-slot="radio-v2-item-control-stack">
        <RadioGroup.Item data-slot="radio-v2-item-control">
          <RadioGroup.ItemIndicator data-slot="radio-v2-item-indicator" />
        </RadioGroup.Item>
      </div>
      <RadioGroup.Item
        data-slot="radio-v2-item-label"
        className={clsx({
          "sr-only": hideLabel,
        })}
      >
        <div data-slot="radio-v2-item-text">
          <span data-slot="radio-v2-item-label-text">{label}</span>
          {description && <span data-slot="radio-v2-item-description">{description}</span>}
        </div>
      </RadioGroup.Item>
    </RadioGroup.Item>
  )
}
