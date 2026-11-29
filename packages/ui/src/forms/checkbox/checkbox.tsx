/** @jsxImportSource react */
import { clsx } from "clsx"
import * as Checkbox from "@radix-ui/react-checkbox"
import { ComponentProps, JSX } from "react"
import { ParentProps } from "@aicraft/ui/react"
export interface CheckboxProps extends ParentProps<ComponentProps<typeof Root>> {
  /** `compact` is the design system checkbox; `standard` keeps the legacy look. */
  appearance?: "standard" | "compact"
  /** Background of the compact control. */
  surface?: "base" | "layer-1"
  hideLabel?: boolean
  description?: JSX.Element
  icon?: JSX.Element
}
export function Checkbox({
  children,
  className,
  label,
  appearance,
  surface,
  hideLabel,
  description,
  icon,
  ...others
}: CheckboxProps) {
  return appearance === "compact" ? (
    <Checkbox.Root {...others} className={className} data-slot="checkbox-v2" data-surface={surface ?? "base"}>
      <div data-slot="checkbox-v2-row">
        <Checkbox.Root data-slot="checkbox-v2-input" />
        <div data-slot="checkbox-v2-control-stack">
          <Checkbox.Indicator data-slot="checkbox-v2-control">
            <Checkbox.Indicator data-slot="checkbox-v2-indicator">
              <svg
                className="checkbox-v2-icon checkbox-v2-icon--check"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path d="M3.53564 8.17857L6.39279 11.75L12.4642 4.25" stroke="currentColor" strokeWidth="1" />
              </svg>
              <svg
                className="checkbox-v2-icon checkbox-v2-icon--minus"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path d="M12.75 8H3.25" stroke="currentColor" strokeLinejoin="round" strokeWidth="1" />
              </svg>
            </Checkbox.Indicator>
          </Checkbox.Indicator>
        </div>
        <div data-slot="checkbox-v2-text">
          {children && (
            <Checkbox.Label
              data-slot="checkbox-v2-label"
              className={clsx({
                "sr-only": hideLabel,
              })}
            >
              {children}
            </Checkbox.Label>
          )}
          {description && <Checkbox.Description data-slot="checkbox-v2-description">{description}</Checkbox.Description>}
        </div>
      </div>
      <Checkbox.ErrorMessage data-slot="checkbox-v2-error" />
    </Checkbox.Root>
  ) : (
    <Checkbox.Root {...others} className={className} data-component="checkbox">
      <Checkbox.Root data-slot="checkbox-checkbox-input" />
      <Checkbox.Indicator data-slot="checkbox-checkbox-control">
        <Checkbox.Indicator data-slot="checkbox-checkbox-indicator">
          {icon || (
            <svg viewBox="0 0 12 12" fill="none" width="10" height="10" xmlns="http://www.w3.org/2000/svg">
              <path
                d="M3 7.17905L5.02703 8.85135L9 3.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="square"
              />
            </svg>
          )}
        </Checkbox.Indicator>
      </Checkbox.Indicator>
      <div data-slot="checkbox-checkbox-content">
        {props.children && (
          <Checkbox.Label
            data-slot="checkbox-checkbox-label"
            className={clsx({
              "sr-only": hideLabel,
            })}
          >
            {props.children}
          </Checkbox.Label>
        )}
        {description && <Checkbox.Description data-slot="checkbox-checkbox-description">{description}</Checkbox.Description>}
        <Checkbox.ErrorMessage data-slot="checkbox-checkbox-error" />
      </div>
    </Checkbox.Root>
  )
}
