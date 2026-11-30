/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { Toaster, toast, type ToasterProps } from "sonner"
import { boundToastDescription } from "./description"
import { ComponentProps, CSSProperties, JSX, ReactNode, createContext, useContext, useEffect, useRef } from "react"
import { useI18n } from "../../context/i18n"
import { prefersReducedMotion } from "../../motion"
import "../../actions/button/button.css"
import "./toast.css"
export interface ToastRegionProps extends ToasterProps {}
function ToastRegion({ className, style, toastOptions, swipeDirections, ...rest }: ToastRegionProps) {
  const i18n = useI18n()
  const region = useRef<HTMLOListElement>(null)
  // The region holds the toasts whenever it exists. Watching it, not the whole body, keeps every DOM change elsewhere
  // in the page (each streamed delta, each mounted row) from scanning the document.
  useEffect(() => {
    const container = region.current
    if (!container) return
    const sync = () => {
      container.querySelectorAll<HTMLElement>(".toast-v2-region .toast-v2").forEach((element) => {
        const hidden = element.dataset.visible === "false"
        element.inert = hidden
        element.tabIndex = hidden ? -1 : 0
      })
    }
    const observer = new MutationObserver(sync)
    observer.observe(container, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-visible"],
    })
    sync()
    return () => observer.disconnect()
  })
  const rtl = isRightToLeft(i18n.locale())

  // Keep clear of the window titlebar, whose height follows the desktop zoom level via the overlay env var.
  const topOffset = "calc(env(titlebar-area-height, 36px) + 12px)"
  return createPortal(
    <Toaster
      ref={region}
      position={rtl ? "top-left" : "top-right"}
      offset={
        rtl
          ? {
              top: topOffset,
              left: 32,
            }
          : {
              top: topOffset,
              right: 32,
            }
      }
      mobileOffset={{
        top: "calc(env(safe-area-inset-top, 0px) + 44px)",
        left: 16,
        right: 16,
      }}
      gap={10}
      duration={5000}
      swipeDirections={["top"]}
      className={["toast-v2-region", className].filter(Boolean).join(" ")}
      style={
        {
          "--width": "320px",
          ...style,
        } as CSSProperties
      }
      toastOptions={{
        ...toastOptions,
        unstyled: true,
        closeButton: true,
        closeButtonAriaLabel: toastOptions?.closeButtonAriaLabel ?? i18n.t("ui.common.dismiss"),
      }}
      {...rest}
    />,
    document.body,
  )
}
const ToastContext = createContext<number | undefined>(undefined)
export interface ToastRootComponentProps {
  toastId: number
  children?: ReactNode
}
function ToastRoot(props: ToastRootComponentProps) {
  return (
    <ToastContext.Provider value={props.toastId}>{props.children}</ToastContext.Provider>
  )
}
function ToastIcon(props: ComponentProps<"div">) {
  return <div data-slot="toast-v2-icon" {...props} />
}
function ToastContent(props: ComponentProps<"div">) {
  return <div data-slot="toast-v2-content" {...props} />
}
function ToastTitle(props: ComponentProps<"div">) {
  return <div data-slot="toast-v2-title" {...props} />
}
function ToastDescription(props: ComponentProps<"div">) {
  return <div data-slot="toast-v2-description" {...props} />
}
function ToastActions(props: ComponentProps<"div">) {
  return <div data-slot="toast-v2-actions" {...props} />
}
function ToastCloseButton({ children, onClick, ...rest }: ComponentProps<"button">) {
  const i18n = useI18n()
  const toastId = useContext(ToastContext)
  return (
    <button
      type="button"
      data-slot="toast-v2-close-button"
      aria-label={i18n.t("ui.common.dismiss")}
      {...rest}
      onClick={(event) => {
        if (onClick instanceof Function) onClick(event)
        if (!event.defaultPrevented && toastId !== undefined) toaster.dismiss(toastId)
      }}
    >
      {children ?? <CloseIcon />}
    </button>
  )
}
function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M4.25 11.75L11.75 4.25" stroke="currentColor" />
      <path d="M11.75 11.75L4.25 4.25" stroke="currentColor" />
    </svg>
  )
}
export const Toast = Object.assign(ToastRoot, {
  Region: ToastRegion,
  Icon: ToastIcon,
  Content: ToastContent,
  Title: ToastTitle,
  Description: ToastDescription,
  Actions: ToastActions,
  CloseButton: ToastCloseButton,
})
let toastV2Id = 0
export const toaster = {
  show(
    render: (props: { toastId: number }) => JSX.Element,
    options?: {
      duration?: number
      persistent?: boolean
      /** Reactive value the toast's height depends on; sonner re-measures when it changes. */
      resize?: () => void
    },
  ) {
    const toastId = --toastV2Id
    toast.custom(
      (id) =>
        render({
          toastId: Number(id),
        }),
      {
        id: toastId,
        className: "toast-v2",
        duration: options?.persistent ? Number.POSITIVE_INFINITY : options?.duration,
        unstyled: true,
        // Sonner only re-measures on title/description changes, so a function-valued description is
        // the hook for a custom toast whose height depends on reactive state. It renders nothing;
        // toast.css collapses the empty description element.
        description: options?.resize
          ? () => {
              options.resize?.()
              return null
            }
          : undefined,
      },
    )
    return toastId
  },
  dismiss(toastId?: number) {
    if (toastId === undefined) {
      activeToastByKey.clear()
      activeToastById.clear()
    } else {
      releaseToast(activeToastById.get(toastId))
    }
    return toast.dismiss(toastId)
  },
}
export interface ToastAction {
  label: string
  variant?: "primary" | "secondary"
  onClick: "dismiss" | (() => void)
}
export interface ToastOptions {
  title?: string
  description?: string
  /** An element, or a render function the toast calls under its own owner, for icons created from imperative code. */
  icon?: JSX.Element | (() => JSX.Element)
  variant?: "default" | "success" | "error" | "loading"
  duration?: number
  persistent?: boolean
  actions?: ToastAction[]
}
interface ActiveToast {
  id: number
  key: string
  options: ToastOptions
  actions?: JSX.Element
}
const activeToastByKey = new Map<string, ActiveToast>()
const activeToastById = new Map<number, ActiveToast>()
export function showToast(options: ToastOptions | string) {
  // SAFETY: `options` is declared `ToastOptions | string`; `typeof` separates the string shorthand from the object.
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- see SAFETY above
  const opts = boundToastDescription(
    typeof options === "string"
      ? {
          description: options,
        }
      : options,
  )
  const key = JSON.stringify({
    title: opts.title,
    description: opts.description,
    variant: opts.variant,
    duration: opts.duration,
    persistent: opts.persistent,
    actions: opts.actions?.map((action) => [action.label, action.variant]),
  })
  const active = activeToastByKey.get(key)
  const toasts = toast.getToasts()
  if (active && toasts.at(-1)?.id === active.id) {
    active.options = opts
    publishToast(active)
    pulseToast(active.id)
    return active.id
  }
  if (active && toasts.some((item) => item.id === active.id)) toaster.dismiss(active.id)
  releaseToast(active)
  const entry: ActiveToast = {
    id: --toastV2Id,
    key,
    options: opts,
  }
  entry.actions = createToastActions(entry)
  activeToastByKey.set(key, entry)
  activeToastById.set(entry.id, entry)
  publishToast(entry)
  return entry.id
}
function publishToast(entry: ActiveToast) {
  const release = () => releaseToast(entry)
  toast(entry.options.title ?? "", {
    id: entry.id,
    description: entry.options.description,
    // SAFETY: sonner inserts `icon` as a JSX child and calls a function child during the toast render;
    // its type omits function children.
    icon: entry.options.icon as JSX.Element,
    action: entry.actions,
    closeButton: true,
    duration: entry.options.persistent ? Number.POSITIVE_INFINITY : entry.options.duration,
    className: `toast-v2 toast-v2--${entry.options.variant ?? "default"}`,
    testId: `toast-v2-${entry.id}`,
    unstyled: true,
    onDismiss: release,
    onAutoClose: release,
  })
}
function createToastActions(entry: ActiveToast) {
  if (!entry.options.actions?.length) return undefined
  return (
    <Toast.Actions>
      {/* A plain map: this JSX is built imperatively by `toast.custom`, outside any component, so nothing would own a
          list child there. */}
      {entry.options.actions.map((action, index) => (
        <button
          type="button"
          data-component="button-v2"
          data-variant={action.variant === "secondary" ? "ghost" : "neutral"}
          data-size="small"
          data-action-variant={action.variant ?? "primary"}
          onClick={() => {
            const onClick = entry.options.actions?.[index]?.onClick
            if (onClick && onClick !== "dismiss") onClick()
            toaster.dismiss(entry.id)
          }}
        >
          {action.label}
        </button>
      ))}
    </Toast.Actions>
  )
}
function pulseToast(toastId: number) {
  if (typeof document === "undefined" || typeof requestAnimationFrame === "undefined") return
  requestAnimationFrame(() => {
    const element = document.querySelector<HTMLElement>(`[data-testid="toast-v2-${toastId}"]`)
    if (!element || prefersReducedMotion()) return
    element.animate(
      [
        {
          scale: 1,
        },
        {
          scale: 1.025,
        },
        {
          scale: 1,
        },
      ],
      {
        duration: 160,
        easing: "ease-out",
      },
    )
  })
}
function releaseToast(entry: ActiveToast | undefined) {
  if (!entry) return
  if (activeToastByKey.get(entry.key) === entry) activeToastByKey.delete(entry.key)
  if (activeToastById.get(entry.id) === entry) activeToastById.delete(entry.id)
}
export interface ToastPromiseOptions<T, U = unknown> {
  loading?: JSX.Element
  success?: (data: T) => JSX.Element
  error?: (error: U) => JSX.Element
}

/** Locales whose script reads right to left; the same set the i18n bridge reports. */
const RIGHT_TO_LEFT = new Set(["ar", "he", "ur", "pa", "fa", "dv"])
function isRightToLeft(locale: string) {
  return RIGHT_TO_LEFT.has(locale.toLowerCase().split("-")[0] ?? "")
}
