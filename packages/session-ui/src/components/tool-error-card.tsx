/** @jsxImportSource react */
import { ComponentProps, useEffect, useMemo } from "react"
import { createStore, mutate, snapshot } from "@aicraft/ui/state"
import { Card, CardDescription } from "@aicraft/ui/card"
import { Collapsible } from "@aicraft/ui/collapsible"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Tooltip } from "@aicraft/ui/tooltip"
import { useI18n } from "@aicraft/ui/context/i18n"
import { createDisclosure } from "./disclosure"
export interface ToolErrorCardProps extends Omit<ComponentProps<typeof Card>, "children" | "variant"> {
  tool: string
  error: string
  title?: string
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  subtitle?: string
  href?: string
  onSubtitleClick?: (event: MouseEvent) => void
}
export function ToolErrorCard({
  tool,
  error,
  title,
  defaultOpen,
  open,
  onOpenChange,
  subtitle,
  href,
  onSubtitleClick,
  ...rest
}: ToolErrorCardProps) {
  const i18n = useI18n()
  const store = createStore({
    copied: false,
    clipped: false,
  })
  const disclosure = createDisclosure({
    open: () => props.open,
    defaultOpen: () => props.defaultOpen ?? false,
    onOpenChange: (open) => props.onOpenChange?.(open),
  })
  const open = disclosure.open
  const copied = () => snapshot(store).copied
  let subtitle: HTMLSpanElement | undefined

  // Measured in the collapsed layout: a clipped subtitle moves from the one-line header into the open body.
  const measure = () => {
    if (!subtitle) return
    mutate(store, (d) => { d.clipped = subtitle.textContent!.includes("\n") || subtitle.scrollWidth > subtitle.clientWidth })
  }
  useEffect(() => {
    if (open()) measure()
  }, [])
  const setOpen = (value: boolean) => {
    if (value) measure()
    disclosure.setOpen(value)
  }
  const name = useMemo(() => {
    if (title) return title
    const map = new Map([
      ["read", "ui.tool.read"],
      ["list", "ui.tool.list"],
      ["glob", "ui.tool.glob"],
      ["grep", "ui.tool.grep"],
      ["subagent", "ui.tool.agent.default"],
      ["webfetch", "ui.tool.webfetch"],
      ["websearch", "ui.tool.websearch"],
      ["shell", "ui.tool.shell"],
      ["execute", "ui.tool.execute"],
      ["edit", "ui.messagePart.title.edit"],
      ["write", "ui.messagePart.title.write"],
      ["skill", "ui.tool.skill"],
      ["patch", "ui.tool.patch"],
      ["question", "ui.tool.questions"],
    ])
    const key = map.get(tool)
    if (!key) return tool
    if (!key.includes(".")) return key
    return i18n.t(key)
  }, [])
  const cleaned = useMemo(() => error.replace(/^Error:\s*/, "").trim(), [])
  const tail = useMemo(() => {
    const value = cleaned
    const prefix = `${tool} `
    if (value.startsWith(prefix)) return value.slice(prefix.length)
    return value
  }, [cleaned])
  const summary = useMemo(() => {
    const head = (tail.split(": ")[0] ?? "").trim()
    if (!head) return i18n.t("ui.toolErrorCard.failed")
    return head[0].toUpperCase() + head.slice(1)
  }, [tail])
  const copy = async () => {
    const text = cleaned
    if (!text) return
    await navigator.clipboard.writeText(text)
    mutate(store, (d) => { d.copied = true })
    setTimeout(() => mutate(store, (d) => { d.copied = false }), 2000)
  }
  const copyButton = () => (
    <Tooltip
      appearance="compact"
      value={copied() ? i18n.t("ui.message.copied") : i18n.t("ui.toolErrorCard.copyError")}
      placement="top"
      gutter={4}
    >
      <IconButton
        icon={<Icon name={copied() ? "check" : "copy"} />}
        size="normal"
        variant="ghost"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation()
          void copy()
        }}
        aria-label={copied() ? i18n.t("ui.message.copied") : i18n.t("ui.toolErrorCard.copyError")}
      />
    </Tooltip>
  )
  return (
    <Card {...rest} data-kind="tool-error-card" data-tool={tool} data-open={open() ? "true" : "false"} variant="error">
      <Collapsible
        className="tool-collapsible"
        data-open={open() ? "true" : "false"}
        open={open()}
        onOpenChange={setOpen}
      >
        <Collapsible.Trigger>
          <div data-component="tool-trigger">
            <div data-slot="basic-tool-tool-trigger-content">
              <span data-slot="basic-tool-tool-indicator" data-component="tool-error-card-icon">
                <Icon name="outline-hexagonal-warning" />
              </span>
              <div data-slot="basic-tool-tool-info">
                <div data-slot="basic-tool-tool-info-structured">
                  <div data-slot="basic-tool-tool-info-main">
                    <span data-slot="basic-tool-tool-title">{name}</span>
                    {subtitle &&
                      (href || !(open() && snapshot(store).clipped)) &&
                      (href ? (
                        <a
                          data-slot="basic-tool-tool-subtitle"
                          className="clickable subagent-link"
                          href={href!}
                          onClick={(event) => {
                            event.stopPropagation()
                            onSubtitleClick?.(event)
                          }}
                        >
                          {subtitle}
                        </a>
                      ) : (
                        <span ref={subtitle} data-slot="basic-tool-tool-subtitle">
                          {subtitle}
                        </span>
                      ))}
                    {!open() && <span data-slot="tool-error-card-summary">{summary}</span>}
                  </div>
                </div>
              </div>
            </div>
            <Collapsible.Arrow />
          </div>
        </Collapsible.Trigger>
        <Collapsible.Content>
          <div data-slot="tool-error-card-content">
            {open() && <div data-slot="tool-error-card-copy">{copyButton()}</div>}
            {snapshot(store).clipped && subtitle && <p data-slot="tool-error-card-subtitle">{snapshot(store).clipped && subtitle}</p>}
            <CardDescription>{cleaned}</CardDescription>
          </div>
        </Collapsible.Content>
      </Collapsible>
    </Card>
  )
}
