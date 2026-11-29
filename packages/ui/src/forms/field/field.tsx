/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, createContext, useContext, useEffect, useId } from "react"
import { ParentProps } from "@aicraft/ui/react"
import { Tooltip } from "@aicraft/ui/tooltip"
type FieldContextValue = {
  controlId: string
  labelId: string
  prefixId: string
  suffixId: string
  invalid: () => boolean
  registerPrefix: () => void
  unregisterPrefix: () => void
  registerSuffix: () => void
  unregisterSuffix: () => void
  getDescribedBy: () => string | undefined
}
const FieldContext = createContext<FieldContextValue>()
function useField() {
  const ctx = useContext(FieldContext)
  if (!ctx) {
    throw new Error("Field subcomponents must be used within <Field>")
  }
  return ctx
}
const CONTROL_SELECTOR = [
  "[data-slot='text-input-v2-input']",
  "[data-slot='textarea-v2-textarea']",
  "[data-component='inline-input']",
].join(", ")
export interface FieldProps extends ComponentProps<"div"> {
  invalid?: boolean
}
function FieldRoot({ invalid, className, classList, children, ...rest }: ParentProps<FieldProps>) {
  const controlId = `field-control-${useId()}`
  const labelId = `field-label-${useId()}`
  const prefixId = `field-prefix-${useId()}`
  const suffixId = `field-suffix-${useId()}`
  const [prefixCount, setPrefixCount] = useState(0)
  const [suffixCount, setSuffixCount] = useState(0)
  let rootRef: HTMLDivElement | undefined
  const ctx: FieldContextValue = {
    controlId,
    labelId,
    prefixId,
    suffixId,
    invalid: () => !!invalid,
    registerPrefix: () => setPrefixCount((n) => n + 1),
    unregisterPrefix: () => setPrefixCount((n) => Math.max(0, n - 1)),
    registerSuffix: () => setSuffixCount((n) => n + 1),
    unregisterSuffix: () => setSuffixCount((n) => Math.max(0, n - 1)),
    getDescribedBy: () => {
      const ids: string[] = []
      if (prefixCount > 0) ids.push(prefixId)
      if (suffixCount > 0) ids.push(suffixId)
      return ids.length > 0 ? ids.join(" ") : undefined
    },
  }
  const syncControlA11y = () => {
    const root = rootRef
    if (!root) return
    const control = root.querySelector(CONTROL_SELECTOR) as HTMLInputElement | HTMLTextAreaElement | null
    if (!control) return
    const shell = control.closest(
      "[data-component='text-input-v2'], [data-component='textarea-v2'], [data-component='inline-input']",
    ) as HTMLElement | null
    control.id = controlId
    control.setAttribute("aria-labelledby", labelId)
    const describedBy = ctx.getDescribedBy()
    if (describedBy) {
      control.setAttribute("aria-describedby", describedBy)
    } else {
      control.removeAttribute("aria-describedby")
    }
    if (ctx.invalid()) {
      control.setAttribute("aria-invalid", "true")
      shell?.setAttribute("data-invalid", "")
    } else {
      control.removeAttribute("aria-invalid")
      shell?.removeAttribute("data-invalid")
    }
  }
  useEffect(() => {
    syncControlA11y()
  }, [])
  useEffect(() => {
    prefixCount
    suffixCount
    invalid
    syncControlA11y()
  }, [prefixCount, suffixCount])
  return (
    <FieldContext.Provider value={ctx}>
      <div
        {...rest}
        ref={rootRef}
        data-component="field-v2"
        data-invalid={invalid ? "" : undefined}
        className={clsx({
          ...classList,
          [className ?? ""]: !!className,
        })}
      >
        {children}
      </div>
    </FieldContext.Provider>
  )
}
function FieldLabelInfoIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M13 13H3V3H13V13ZM6.46777 6.81641V7.81641H7.5791V11.3721H8.5791V6.81641H6.46777ZM7.30078 4.62891V5.62891H8.85645V4.62891H7.30078Z"
        fill="currentColor"
      />
    </svg>
  )
}
export interface FieldLabelProps extends ComponentProps<"label"> {
  /** When set, shows the info icon with a tooltip containing this text. */
  tooltip?: string
}
function FieldLabel({ className, classList, children, tooltip, ...rest }: ParentProps<FieldLabelProps>) {
  const field = useField()
  return (
    <label
      {...rest}
      id={field.labelId}
      htmlFor={field.controlId}
      data-slot="field-v2-label"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      <span data-slot="field-v2-label-text">{children}</span>
      {tooltip && (
        <Tooltip value={tooltip}>
          <button
            type="button"
            data-slot="field-v2-label-info"
            aria-label={tooltip}
            onClick={(e) => e.stopPropagation()}
          >
            <FieldLabelInfoIcon />
          </button>
        </Tooltip>
      )}
    </label>
  )
}
function FieldPrefix({ className, classList, children, ...rest }: ParentProps<ComponentProps<"div">>) {
  const field = useField()
  useEffect(() => {
    field.registerPrefix()
    useEffect(() => {
      return () => field.unregisterPrefix()
    }, [])
  }, [])
  return (
    <div
      {...rest}
      id={field.prefixId}
      data-slot="field-v2-prefix"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </div>
  )
}
function FieldSuffix({ className, classList, children, ...rest }: ParentProps<ComponentProps<"div">>) {
  const field = useField()
  useEffect(() => {
    field.registerSuffix()
    useEffect(() => {
      return () => field.unregisterSuffix()
    }, [])
  }, [])
  return (
    <div
      {...rest}
      id={field.suffixId}
      data-slot="field-v2-suffix"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </div>
  )
}

/** Optional layout wrapper around the control. */
function FieldControl({ className, classList, children, ...rest }: ParentProps<ComponentProps<"div">>) {
  return (
    <div
      {...rest}
      data-slot="field-v2-control"
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </div>
  )
}
export const Field = Object.assign(FieldRoot, {
  Label: FieldLabel,
  Prefix: FieldPrefix,
  Suffix: FieldSuffix,
  Control: FieldControl,
})
