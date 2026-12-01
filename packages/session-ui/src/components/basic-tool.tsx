/** @jsxImportSource react */
import { clsx } from "clsx"
import { JSX, type KeyboardEventHandler, type MouseEventHandler } from "react"
import { Option, Schema } from "effect"
import { useI18n } from "@aicraft/ui/context/i18n"
import { Collapsible } from "@aicraft/ui/collapsible"
import type { IconProps } from "@aicraft/ui/icon"
import { TextShimmer } from "@aicraft/ui/text-shimmer"
import { createDisclosure } from "./disclosure"

export type TriggerTitle = {
  title: string
  titleClass?: string
  subtitle?: string
  subtitleClass?: string
  args?: string[]
  argsClass?: string
  action?: JSX.Element
}

const isTriggerTitle = (value: TriggerTitle | JSX.Element): value is TriggerTitle =>
  value instanceof Object && !("nodeType" in value) && "title" in value

export interface BasicToolProps {
  icon: IconProps["name"]
  trigger: TriggerTitle | JSX.Element | ((open: boolean) => JSX.Element)
  children?: JSX.Element | null
  /** Declare known content without constructing lazy JSX to test its presence. */
  hasContent?: boolean
  status?: string
  hideDetails?: boolean
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  forceOpen?: boolean
  allowOpenWhilePending?: boolean
  defer?: boolean
  locked?: boolean
  rail?: boolean
  onSubtitleClick?: () => void
  onTriggerClick?: MouseEventHandler<HTMLElement>
  onTriggerKeyDown?: KeyboardEventHandler<HTMLElement>
  triggerHref?: string
  triggerAsLink?: boolean
  clickable?: boolean
  compact?: boolean
  /** Rendered beside the trigger rather than inside it, so it can be its own button. Shown on hover or focus. */
  action?: JSX.Element
}

export function BasicTool(props: BasicToolProps) {
  const pending = props.status === "streaming" || props.status === "running"
  const hasChildren = props.hasContent ?? (props.defer ? "children" in props : props.children)

  const disclosure = createDisclosure({
    open: props.open,
    defaultOpen: props.defaultOpen,
    forceOpen: props.forceOpen,
    defer: props.defer,
    queue: "deferred",
    locked: props.locked,
    pending,
    allowOpenWhilePending: props.allowOpenWhilePending,
    onOpenChange: props.onOpenChange,
  })

  const open = disclosure.open
  const triggerContent = props.trigger instanceof Function ? props.trigger(open) : props.trigger
  const triggerTitle = isTriggerTitle(triggerContent) ? triggerContent : undefined
  const triggerNode = isTriggerTitle(triggerContent) ? undefined : triggerContent

  const trigger = (
    <div
      data-component="tool-trigger"
      data-clickable={props.clickable ? "true" : undefined}
      data-hide-details={props.hideDetails ? "true" : undefined}
    >
      <div data-slot="basic-tool-tool-trigger-content">
        <div data-slot="basic-tool-tool-info">
          {triggerTitle ? (
            <div data-slot="basic-tool-tool-info-structured">
              <div data-slot="basic-tool-tool-info-main">
                <span data-slot="basic-tool-tool-title" className={clsx({ [triggerTitle.titleClass ?? ""]: !!triggerTitle.titleClass })}>
                  <TextShimmer text={triggerTitle.title} active={pending} />
                </span>
                {(!pending || triggerTitle.subtitle || triggerTitle.args?.length) && (
                  <>
                    {triggerTitle.subtitle && (
                      <span
                        data-slot="basic-tool-tool-subtitle"
                        className={clsx({
                          [triggerTitle.subtitleClass ?? ""]: !!triggerTitle.subtitleClass,
                          clickable: !!props.onSubtitleClick,
                        })}
                        onClick={(e) => {
                          if (props.onSubtitleClick) {
                            e.stopPropagation()
                            props.onSubtitleClick()
                          }
                        }}
                      >
                        {triggerTitle.subtitle}
                      </span>
                    )}
                    {!!triggerTitle.args?.length &&
                      triggerTitle.args.map((arg) => (
                        <span
                          key={arg}
                          data-slot="basic-tool-tool-arg"
                          className={clsx({ [triggerTitle.argsClass ?? ""]: !!triggerTitle.argsClass })}
                        >
                          {arg}
                        </span>
                      ))}
                  </>
                )}
              </div>
              {!pending && triggerTitle.action && <span data-slot="basic-tool-tool-action">{triggerTitle.action}</span>}
            </div>
          ) : (
            triggerNode
          )}
        </div>
      </div>
      {hasChildren && !props.hideDetails && disclosure.canToggle && <Collapsible.Arrow />}
    </div>
  )

  return (
    <Collapsible
      open={open}
      onOpenChange={props.locked ? undefined : disclosure.setOpen}
      className="tool-collapsible"
      data-compact={props.compact ? "true" : undefined}
      data-rail={props.rail === false ? "false" : undefined}
      data-has-action={props.action ? "true" : undefined}
    >
      {props.locked ? (
        <div data-slot="collapsible-trigger" data-locked data-hide-details={props.hideDetails ? "true" : undefined}>
          {trigger}
        </div>
      ) : (
        <Collapsible.Trigger
          data-hide-details={props.hideDetails ? "true" : undefined}
          onClick={props.onTriggerClick}
          onKeyDown={props.onTriggerKeyDown}
          // The trigger is an anchor when the tool links somewhere, and a button otherwise. Radix's Trigger renders its
          // own button, so `asChild` hands it this element instead of nesting one inside the other.
          asChild={props.triggerAsLink || props.triggerHref !== undefined}
        >
          {props.triggerAsLink || props.triggerHref !== undefined ? (
            <a
              href={props.triggerHref}
              role={!props.triggerHref && props.clickable ? "button" : undefined}
              tabIndex={!props.triggerHref && props.clickable ? 0 : undefined}
              data-hide-details={props.hideDetails ? "true" : undefined}
            >
              {trigger}
            </a>
          ) : (
            trigger
          )}
        </Collapsible.Trigger>
      )}
      {props.action && <span data-slot="basic-tool-action">{props.action}</span>}
      {hasChildren &&
        !props.hideDetails &&
        (props.locked && open && !props.defer ? (
          <div data-slot="collapsible-content" data-expanded="">
            {props.children}
          </div>
        ) : (
          <Collapsible.Content>{(!props.defer || disclosure.mounted) && props.children}</Collapsible.Content>
        ))}
    </Collapsible>
  )
}

// SAFETY: tool input is an open per-tool record. GenericTool shows arbitrary keys and decodes each value it reads.
// oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- see SAFETY above
type GenericToolInput = Record<string, unknown>

const labelKeys = ["description", "query", "url", "path", "pattern", "name"]

const labelValue = Schema.decodeUnknownOption(Schema.NonEmptyString)

const argValue = Schema.decodeUnknownOption(Schema.Union([Schema.String, Schema.Number, Schema.Boolean]))

function label(input: GenericToolInput | undefined) {
  return labelKeys.flatMap((key) => Option.toArray(labelValue(input?.[key])))[0]
}

function args(input: GenericToolInput | undefined) {
  if (!input) return []

  return Object.entries(input)
    .filter(([key]) => !labelKeys.includes(key))
    .flatMap(([key, value]) => Option.toArray(argValue(value)).map((arg) => `${key}=${arg}`))
    .slice(0, 3)
}

export function GenericTool(props: { tool: string; status?: string; hideDetails?: boolean; input?: GenericToolInput }) {
  const i18n = useI18n()

  return (
    <BasicTool
      icon="mcp"
      status={props.status}
      trigger={{
        title: i18n.t("ui.basicTool.called", {
          tool: props.tool,
        }),
        subtitle: label(props.input),
        args: args(props.input),
      }}
      hideDetails={props.hideDetails}
    />
  )
}
