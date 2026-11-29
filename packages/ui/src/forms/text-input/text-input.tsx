/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, JSX } from "react"
import { Icon } from "@aicraft/ui/icon"
import { useI18n } from "../../context/i18n"
export interface TextInputProps extends Omit<ComponentProps<"input">, "type"> {
  /** Icon or adornment shown before the field value. */
  leadingIcon?: JSX.Element
  /** Actions after the field value, such as icon buttons. */
  trailing?: JSX.Element
  /** Show the trailing copy action. */
  showCopyButton?: boolean
  /** Show the trailing clear action. */
  showClearButton?: boolean
  /** Icon used by the trailing clear action. */
  clearIcon?: ComponentProps<typeof Icon>["name"]
  /** Accessible label for the copy button. */
  copyLabel?: string
  /** Accessible label for the clear button. */
  clearLabel?: string
  onCopyClick?: (event: MouseEvent) => void
  onClearClick?: (event: MouseEvent) => void
  /** Apply tabular numerals to the field value. */
  numeric?: boolean
  /** Error styling for the field and value text. */
  invalid?: boolean
  /** `small` is 24px tall; `base` is 28px tall; `large` is 32px tall. */
  appearance?: "small" | "base" | "large"
  /** Background surface; invisible gains a fill on hover. */
  surface?: "base" | "layer-1" | "invisible"
  type?: ComponentProps<"input">["type"]
}
export function TextInput({
  className,
  classList,
  leadingIcon,
  trailing,
  showCopyButton,
  showClearButton,
  clearIcon,
  copyLabel,
  clearLabel,
  onCopyClick,
  onClearClick,
  numeric,
  invalid,
  appearance,
  surface,
  disabled,
  ...inputProps
}: TextInputProps) {
  const i18n = useI18n()
  return (
    <div
      data-component="text-input-v2"
      data-disabled={disabled ? "" : undefined}
      data-invalid={invalid ? "" : undefined}
      data-numeric={numeric ? "" : undefined}
      data-appearance={appearance ?? "base"}
      data-surface={surface ?? "base"}
      data-leading-icon={leadingIcon ? "" : undefined}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      <div data-slot="text-input-v2-value">
        {leadingIcon && <span data-slot="text-input-v2-leading-icon">{leadingIcon}</span>}
        <input
          {...inputProps}
          type={inputProps.type ?? "text"}
          disabled={disabled}
          aria-invalid={invalid ? true : undefined}
          data-slot="text-input-v2-input"
        />
      </div>
      {(showClearButton || showCopyButton) && (
        <button
          type="button"
          data-slot="text-input-v2-icon-button"
          data-variant={showClearButton ? "clear" : "copy"}
          aria-label={
            showClearButton ? (clearLabel ?? i18n.t("ui.common.clear")) : (copyLabel ?? i18n.t("ui.message.copy"))
          }
          disabled={disabled}
          onMouseDown={(event) => {
            if (!showClearButton) return
            event.preventDefault()
          }}
          onClick={(event) => {
            if (showClearButton) {
              onClearClick?.(event)
              return
            }
            onCopyClick?.(event)
          }}
        >
          <Icon name={showClearButton ? (clearIcon ?? "xmark-small") : "copy"} />
        </button>
      )}
      {trailing && <div data-slot="text-input-v2-trailing">{trailing}</div>}
    </div>
  )
}
