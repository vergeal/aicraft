/** @jsxImportSource react */
import { clsx } from "clsx"
import * as Tabs from "@radix-ui/react-tabs"
import { JSX, createContext, useContext } from "react"
import { ComponentProps } from "react"
import { Component, ParentProps } from "@aicraft/ui/react"
import { useI18n } from "../../context/i18n"
export type TabsVariant = "panel" | "underline" | "surface" | "line" | "pill" | "settings"
export interface TabsProps extends ComponentProps<typeof Root> {
  variant?: TabsVariant
  orientation?: "horizontal" | "vertical"
}
export interface TabsListProps extends ComponentProps<typeof List> {}
export interface TabsTriggerProps extends ComponentProps<typeof Trigger> {
  classes?: {
    button?: string
  }
  closeButton?: JSX.Element
  hideCloseButton?: boolean
  onMiddleClick?: () => void
  subtext?: JSX.Element | string
}
export interface TabsCloseButtonProps extends ComponentProps<"button"> {}
export interface TabsContentProps extends ComponentProps<typeof Content> {}
const TabsContext = createContext<{
  current: () => boolean
}>({
  current: () => false,
})
function TabsRoot({ className, classList, variant = "panel", orientation, children, ...rest }: TabsProps) {
  const current = () => variant === "line" || variant === "pill" || variant === "settings"
  const dataVariant = () => {
    if (variant === "panel" || variant === "line") return "normal"
    if (variant === "underline") return "alt"
    if (variant === "surface") return "pill"
    return variant
  }
  return (
    <TabsContext.Provider
      value={{
        current,
      }}
    >
      <Tabs.Root
        {...rest}
        orientation={orientation}
        data-component={current() ? "tabs-v2" : "tabs"}
        data-variant={dataVariant()}
        data-orientation={orientation || "horizontal"}
        className={clsx({
          ...classList,
          [className ?? ""]: !!className,
        })}
      >
        {children}
      </Tabs.Root>
    </TabsContext.Provider>
  )
}
function TabsList({ className, classList, ...rest }: TabsListProps) {
  const ctx = useContext(TabsContext)
  return (
    <Tabs.List
      {...rest}
      data-slot={ctx.current() ? "tabs-v2-list" : "tabs-list"}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    />
  )
}
function TabsTrigger({
  className,
  classList,
  classes,
  children,
  closeButton,
  hideCloseButton,
  onMiddleClick,
  subtext,
  dir,
  ...rest
}: ParentProps<TabsTriggerProps>) {
  const ctx = useContext(TabsContext)
  const wrapperSlot = () => (ctx.current() ? "tabs-v2-trigger-wrapper" : "tabs-trigger-wrapper")
  const triggerSlot = () => (ctx.current() ? "tabs-v2-trigger" : "tabs-trigger")
  const closeSlot = () => (ctx.current() ? "tabs-v2-trigger-close-button" : "tabs-trigger-close-button")
  return (
    <div
      data-slot={wrapperSlot()}
      data-value={props.value}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
      onMouseDown={(event) => {
        if (event.button !== 1 || !onMiddleClick) return
        event.preventDefault()
      }}
      onAuxClick={(event) => {
        if (event.button !== 1 || !onMiddleClick) return
        event.preventDefault()
        onMiddleClick()
      }}
    >
      <Tabs.Trigger
        {...rest}
        dir={dir ?? "auto"}
        data-slot={triggerSlot()}
        data-value={props.value}
        className={clsx({
          [classes?.button ?? ""]: !!classes?.button,
        })}
      >
        {ctx.current() ? (
          <span className="inline-flex items-center gap-2" data-slot="tabs-v2-trigger-content">
            {children}
            {subtext && (
              <span data-slot="tabs-v2-subtext" className="ms-2 text-xs text-text-weak">
                {subtext}
              </span>
            )}
          </span>
        ) : (
          children
        )}
      </Tabs.Trigger>
      {closeButton && (
        <div data-slot={closeSlot()} data-hidden={hideCloseButton ? "" : undefined}>
          {closeButton}
        </div>
      )}
    </div>
  )
}
function TabsCloseButton(props: TabsCloseButtonProps) {
  const { className, classList, onClick, onPointerDown, ...rest } = props
  const i18n = useI18n()
  return (
    <button
      type="button"
      {...rest}
      aria-label={props["aria-label"] ?? i18n.t("ui.tabs.close")}
      data-slot="tabs-close-button"
      className={clsx({
        [className ?? ""]: !!className,
        ...classList,
      })}
      onPointerDown={(event) => {
        event.stopPropagation()
        if (typeof onPointerDown === "function") onPointerDown(event)
      }}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (typeof onClick === "function") onClick(event)
      }}
    >
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d="M10.8889 3.11108L3.11108 10.8889" stroke="currentColor" strokeLinejoin="round" />
        <path d="M3.11108 3.11108L10.8889 10.8889" stroke="currentColor" strokeLinejoin="round" />
      </svg>
    </button>
  )
}
function TabsContent({ className, classList, children, ...rest }: ParentProps<TabsContentProps>) {
  const ctx = useContext(TabsContext)
  return (
    <Tabs.Content
      {...rest}
      data-slot={ctx.current() ? "tabs-v2-content" : "tabs-content"}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      {children}
    </Tabs.Content>
  )
}
const TabsSectionTitle: Component<ParentProps> = (props) => {
  const ctx = useContext(TabsContext)
  return <div data-slot={ctx.current() ? "tabs-v2-section-title" : "tabs-section-title"}>{props.children}</div>
}
export const Tabs = Object.assign(TabsRoot, {
  List: TabsList,
  Trigger: TabsTrigger,
  CloseButton: TabsCloseButton,
  Content: TabsContent,
  SectionTitle: TabsSectionTitle,
})
