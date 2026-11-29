/** @jsxImportSource react */
import { clsx } from "clsx"
import * as TextFieldPrimitive from "@aicraft/ui/react"
import { ComponentProps, useState } from "react"
import { useI18n } from "../context/i18n"
import { IconButton } from "@aicraft/ui/icon-button"
import { Icon } from "@aicraft/ui/icon"
import { Tooltip } from "@aicraft/ui/tooltip"
export interface TextFieldProps
  extends ComponentProps<"input">,
    Partial<
      Pick<
        ComponentProps<typeof Kobalte>,
        | "name"
        | "defaultValue"
        | "value"
        | "onChange"
        | "onKeyDown"
        | "validationState"
        | "required"
        | "disabled"
        | "readOnly"
      >
    > {
  label?: string
  hideLabel?: boolean
  description?: string
  error?: string
  variant?: "normal" | "ghost"
  copyable?: boolean
  copyKind?: "clipboard" | "link"
  multiline?: boolean
}
export function TextField({
  name,
  defaultValue,
  value,
  onChange,
  onKeyDown,
  validationState,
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
    const value = value ?? defaultValue ?? ""
    await navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  function handleClick() {
    if (copyable) void handleCopy()
  }
  return (
    <TextFieldPrimitive.Root
      data-component="input"
      data-variant={variant || "normal"}
      name={name}
      defaultValue={defaultValue}
      value={value}
      onChange={onChange}
      onKeyDown={onKeyDown}
      onClick={handleClick}
      required={required}
      disabled={disabled}
      readOnly={readOnly}
      validationState={validationState}
    >
      {label && (
        <TextFieldPrimitive.Root.Label
          data-slot="input-label"
          className={clsx({
            "sr-only": hideLabel,
          })}
        >
          {label}
        </TextFieldPrimitive.Root.Label>
      )}
      <div data-slot="input-wrapper">
        {multiline ? (
          <TextFieldPrimitive.Root.TextArea {...others} autoResize data-slot="input-input" className={className} />
        ) : (
          <TextFieldPrimitive.Input {...others} data-slot="input-input" className={className} />
        )}
        {copyable && (
          <Tooltip
            appearance="compact"
            value={copyLabel}
            placement="top"
            gutter={4}
            forceOpen={copied ? true : undefined}
            skipDelayDuration={0}
          >
            <IconButton
              type="button"
              icon={<Icon name={icon()} />}
              variant="ghost"
              onClick={handleCopy}
              tabIndex={-1}
              data-slot="input-copy-button"
              aria-label={label()}
            />
          </Tooltip>
        )}
      </div>
      {description && <TextFieldPrimitive.Description data-slot="input-description">{description}</TextFieldPrimitive.Description>}
      <TextFieldPrimitive.ErrorMessage data-slot="input-error" forceMount={!!error}>
        {error}
      </TextFieldPrimitive.ErrorMessage>
    </TextFieldPrimitive.Root>
  )
}
