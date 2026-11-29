/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, KeyboardEventHandler, Ref, useState } from "react"
import { useI18n } from "../context/i18n"
import { IconButton } from "@aicraft/ui/icon-button"
import { Icon } from "@aicraft/ui/icon"
import { Tooltip } from "@aicraft/ui/tooltip"
export interface TextFieldProps
  extends Omit<ComponentProps<"input">, "onChange" | "value" | "defaultValue" | "onKeyDown" | "ref"> {
  /** The field is an input or, with `multiline`, a textarea, so the ref receives whichever it rendered. */
  ref?: Ref<HTMLInputElement | HTMLTextAreaElement>
  label?: string
  hideLabel?: boolean
  description?: string
  error?: string
  variant?: "normal" | "ghost"
  copyable?: boolean
  copyKind?: "clipboard" | "link"
  multiline?: boolean
  /** Text value, reported through `onChange` as a plain string in the field's own event. */
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  /** The field is an input or, with `multiline`, a textarea; a handler that takes either fits both. */
  onKeyDown?: KeyboardEventHandler<HTMLInputElement | HTMLTextAreaElement>
}
export function TextField({
  name,
  defaultValue,
  value,
  onChange,
  onKeyDown,
  required,
  disabled,
  readOnly,
  className,
  label,
  hideLabel,
  description,
  error,
  variant,
  copyable,
  copyKind,
  multiline,
  ref,
  ...others
}: TextFieldProps) {
  const i18n = useI18n()
  const [copied, setCopied] = useState(false)
  const copyLabel = copied
    ? i18n.t("ui.textField.copied")
    : copyKind === "link"
      ? i18n.t("ui.textField.copyLink")
      : i18n.t("ui.textField.copyToClipboard")
  const copyIcon = copied ? "check" : copyKind === "link" ? "link" : "copy"
  async function handleCopy() {
    await navigator.clipboard.writeText(value ?? defaultValue ?? "")
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div
      data-component="input"
      data-variant={variant || "normal"}
      data-invalid={error ? "" : undefined}
      onClick={() => {
        if (copyable) void handleCopy()
      }}
    >
      {label && (
        <label data-slot="input-label" className={clsx({ "sr-only": hideLabel })}>
          {label}
        </label>
      )}
      <div data-slot="input-wrapper">
        {multiline ? (
          <textarea
            // SAFETY: the two elements share every attribute this component accepts; only element-specific handlers
            // (`onCopy` and friends) are typed per element, and a caller of a text field cannot reach them by kind.
            {...(others as ComponentProps<"textarea">)}
            name={name}
            defaultValue={defaultValue}
            value={value}
            required={required}
            disabled={disabled}
            readOnly={readOnly}
            onChange={(event) => onChange?.(event.currentTarget.value)}
            onKeyDown={onKeyDown}
            ref={ref ? (element) => applyRef(ref, element) : undefined}
            data-slot="input-input"
            className={className}
          />
        ) : (
          <input
            {...others}
            name={name}
            defaultValue={defaultValue}
            value={value}
            required={required}
            disabled={disabled}
            readOnly={readOnly}
            onChange={(event) => onChange?.(event.currentTarget.value)}
            onKeyDown={onKeyDown}
            ref={ref ? (element) => applyRef(ref, element) : undefined}
            data-slot="input-input"
            className={className}
          />
        )}
        {copyable && (
          <Tooltip
            appearance="compact"
            value={<span>{copyLabel}</span>}
            placement="top"
            gutter={4}
            forceOpen={copied || undefined}
          >
            <IconButton
              type="button"
              icon={<Icon name={copyIcon} />}
              variant="ghost"
              onClick={handleCopy}
              tabIndex={-1}
              data-slot="input-copy-button"
              aria-label={copyLabel}
            />
          </Tooltip>
        )}
      </div>
      {description && <span data-slot="input-description">{description}</span>}
      <span data-slot="input-error" data-force-mount={error ? "" : undefined}>
        {error}
      </span>
    </div>
  )
}

/** Hands the rendered control to a callback ref or an object ref, whichever the caller passed. */
function applyRef(ref: Ref<HTMLInputElement | HTMLTextAreaElement>, element: HTMLInputElement | HTMLTextAreaElement | null) {
  if (typeof ref === "function") ref(element)
  else if (ref) ref.current = element
}
