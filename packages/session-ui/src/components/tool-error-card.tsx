/** @jsxImportSource react */
import { ComponentProps, useEffect, useMemo, useRef, useState } from "react"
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
  onSubtitleClick?: (event: globalThis.MouseEvent) => void
}

export function ToolErrorCard({
  tool,
  error,
  title,
  defaultOpen,
  open: controlledOpen,
  onOpenChange,
  subtitle,
  href,
  onSubtitleClick,
  ...rest
}: ToolErrorCardProps) {
  const i18n = useI18n()
  const [copied, setCopied] = useState(false)
  const [clipped, setClipped] = useState(false)
  const disclosure = createDisclosure({
    open: controlledOpen,
    defaultOpen,
    onOpenChange,
  })
  const open = disclosure.open
  const subtitleRef = useRef<HTMLSpanElement>(null)

  // Measured in the collapsed layout: a clipped subtitle moves from the one-line header into the open body.
  const measure = () => {
    const element = subtitleRef.current
    if (!element) return
    setClipped(element.textContent!.includes("\n") || element.scrollWidth > element.clientWidth)
  }
  useEffect(() => {
    if (open) measure()
  }, [open])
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
  }, [title, tool, i18n])
  const cleaned = useMemo(() => error.replace(/^Error:\s*/, "").trim(), [error])
  const tail = useMemo(() => {
    const prefix = `${tool} `
    if (cleaned.startsWith(prefix)) return cleaned.slice(prefix.length)
    return cleaned
  }, [cleaned, tool])
  const summary = useMemo(() => {
    const head = (tail.split(": ")[0] ?? "").trim()
    if (!head) return i18n.t("ui.toolErrorCard.failed")
    return head[0].toUpperCase() + head.slice(1)
  }, [tail, i18n])
  const copy = async () => {
    if (!cleaned) return
    await navigator.clipboard.writeText(cleaned)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  const copyLabel = copied ? i18n.t("ui.message.copied") : i18n.t("ui.toolErrorCard.copyError")
  return (
    <Card {...rest} data-kind="tool-error-card" data-tool={tool} data-open={open ? "true" : "false"} variant="error">
      <Collapsible className="tool-collapsible" data-open={open ? "true" : "false"} open={open} onOpenChange={setOpen}>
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
                      (href || !(open && clipped)) &&
                      (href ? (
                        <a
                          data-slot="basic-tool-tool-subtitle"
                          className="clickable subagent-link"
                          href={href}
                          onClick={(event) => {
                            event.stopPropagation()
                            onSubtitleClick?.(event.nativeEvent)
                          }}
                        >
                          {subtitle}
                        </a>
                      ) : (
                        <span ref={subtitleRef} data-slot="basic-tool-tool-subtitle">
                          {subtitle}
                        </span>
                      ))}
                    {!open && <span data-slot="tool-error-card-summary">{summary}</span>}
                  </div>
                </div>
              </div>
            </div>
            <Collapsible.Arrow />
          </div>
        </Collapsible.Trigger>
        <Collapsible.Content>
          <div data-slot="tool-error-card-content">
            {open && (
              <div data-slot="tool-error-card-copy">
                <Tooltip appearance="compact" value={<>{copyLabel}</>} placement="top" gutter={4}>
                  <IconButton
                    icon={<Icon name={copied ? "check" : "copy"} />}
                    size="normal"
                    variant="ghost"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation()
                      void copy()
                    }}
                    aria-label={copyLabel}
                  />
                </Tooltip>
              </div>
            )}
            {clipped && subtitle && <p data-slot="tool-error-card-subtitle">{subtitle}</p>}
            <CardDescription>{cleaned}</CardDescription>
          </div>
        </Collapsible.Content>
      </Collapsible>
    </Card>
  )
}
