/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { ComponentProps, ReactNode, useMemo } from "react"
import type { SessionMessageInfo } from "@aicraft/client/promise"
import { ProgressCircle } from "@aicraft/ui/progress-circle"
import { Button } from "@aicraft/ui/button"
import { Menu } from "@aicraft/ui/menu"
import { Tooltip } from "@aicraft/ui/tooltip"
import { useI18n } from "@aicraft/ui/context/i18n"
import { lastAssistantWithUsage } from "@aicraft/client/solid"
import { usePlugin, type MountedSession } from "@aicraft/aix/gui"
import { catalogModel, syncCatalog } from "./catalog"
import { createCNY, flashCostBreakdown } from "./cost"
/** 没有会话时的稳定空表，免得下游 memo 每渲染都当作新输入重算。 */
const noMessages: SessionMessageInfo[] = []
export function SessionContextUsage(props: {
  session: MountedSession
  /** False while the session's view is detached; it loads nothing until selected again. */
  active?: boolean
  variant?: "button" | "indicator"
  placement?: ComponentProps<typeof Tooltip>["placement"]
  /** The button shows only its ring and opens the usage in a menu, so a narrow header keeps room for the title. */
  compact?: boolean
}) {
  const ctx = usePlugin()
  const layout = ctx.layout
  const i18n = useI18n()
  syncCatalog(
    () => props.session,
    () => props.active !== false,
  )
  // 这些值全部来自会话 store 与 props：消息和会话随流式输出更新，variant 由调用方决定，都不能冻结首渲染。
  const variant = props.variant ?? "button"
  const messages = props.session.id ? props.session.server.data.session.message.list(props.session.id) : noMessages
  const cny = useMemo(() => createCNY(i18n.locale()), [i18n.locale()])
  const info = props.session.id ? props.session.server.data.session.get(props.session.id) : undefined

  // Same step as the TUI: after the last completed compaction and before an undo boundary.
  const context = useMemo(() => {
    const message = lastAssistantWithUsage(messages, info?.revert?.messageID)
    if (!message) return
    const model = catalogModel(props.session, message.model)?.model

    // Context occupancy is the prompt side only, as the panel's window bar shows it: output and reasoning are
    // already spent, not resident in the next request.
    const total = message.tokens.input + message.tokens.cache.read + message.tokens.cache.write
    return {
      total,
      usage: model?.limit.context ? Math.round((total / model.limit.context) * 100) : null,
    }
  }, [messages, info])
  const tokens = useMemo(
    () =>
      new Intl.NumberFormat(i18n.locale(), {
        notation: "compact",
        maximumFractionDigits: 0,
      })
        .format(context?.total ?? 0)
        .toLocaleLowerCase(i18n.locale()),
    [context, i18n.locale()],
  )

  // Priced at Flash rates for every model. A root session's cost includes its subagent sessions, as in the TUI.
  const spend = (() => {
    const id = props.session.id
    if (!id) return
    const session = props.session.server.data.session.get(id)
    if (!session) return
    if (session.parentID) return flashCostBreakdown([session.tokens])
    const family = props.session.server.data.session.family(id)
    return flashCostBreakdown(
      (family.length ? family : [id]).flatMap((member) => props.session.server.data.session.get(member)?.tokens ?? []),
    )
  })()
  const spent = useMemo(() => spend?.total ?? 0, [spend])
  const cost = useMemo(() => cny(spent), [cny, spent])

  // Every token has a Flash price, so any recorded usage carries a cost.
  const showCost = useMemo(() => spent > 0, [spent])
  const openContext = () => {
    if (!props.session.id) return
    layout.toggle(`${ctx.id}:main`, props.session)
  }
  const viewContext = () => {
    if (!props.session.id) return
    layout.open(`${ctx.id}:main`, props.session)
  }
  const circle = () => (
    <div className="flex items-center justify-center">
      <ProgressCircle
        appearance="indicator"
        size={16}
        strokeWidth={2}
        percentage={context?.usage ?? 0}
        style={{
          ["--progress-circle-background" as string]: "var(--v2-background-bg-layer-04)",
          ["--progress-circle-background-overlay" as string]: "var(--v2-overlay-simple-overlay-pressed, transparent)",
          ["--progress-circle-progress" as string]: "var(--v2-icon-icon-base, var(--icon-base))",
        }}
      />
    </div>
  )
  const compactCircle = () => (
    <div className="flex items-center justify-center">
      <ProgressCircle appearance="compact" size={16} percentage={context?.usage ?? 0} />
    </div>
  )
  const menuRow = (name: ReactNode, value: ReactNode) => (
    <div className="flex h-7 min-w-0 items-center gap-4 px-3 text-[13px] font-[440] leading-[var(--line-height-compact)] tracking-[-0.04px]">
      <span className="shrink-0 text-v2-text-text-muted">{name}</span>
      <span className="ml-auto min-w-0 truncate text-right tabular-nums text-v2-text-text-base">{value}</span>
    </div>
  )
  const usageMenu = () => (
    <Menu modal={false}>
      <Tooltip value={<span>{ctx.t("usage.view")}</span>} placement={props.placement ?? "top"}>
        <Menu.Trigger asChild>
          <Button
            type="button"
            variant="ghost-muted"
            className="group shrink-0"
            style={{
              padding: "0 6px",
              color: "var(--v2-text-text-faint)",
            }}
            aria-label={ctx.t("usage.view")}
          >
            {compactCircle()}
          </Button>
        </Menu.Trigger>
      </Tooltip>
      {createPortal(
        <Menu.Content className="w-[200px] max-w-[calc(100vw-16px)]" aria-label={ctx.t("usage.view")}>
          {menuRow(ctx.t("usage.tokens"), context?.total.toLocaleString(i18n.locale()) ?? "0")}
          {showCost && menuRow(ctx.t("usage.cost"), cost)}
          {menuRow(ctx.t("usage.usage"), `${context?.usage ?? 0}%`)}
          <Menu.Separator />
          <Menu.Item onSelect={viewContext}>{ctx.t("usage.view")}</Menu.Item>
        </Menu.Content>,
        document.body,
      )}
    </Menu>
  )
  return (
    props.session.id &&
    (!props.compact ? (
      variant === "indicator" ? (
        circle()
      ) : (
        <div className="flex shrink-0 items-center">
          <Tooltip value={<span>{ctx.t("usage.toggle")}</span>} placement={props.placement ?? "top"}>
            <Button
              type="button"
              variant="ghost-muted"
              className="group shrink-0"
              style={{
                padding: "0 6px",
                color: "var(--v2-text-text-faint)",
              }}
              onClick={openContext}
              aria-expanded={layout.state(`${ctx.id}:main`, props.session) === "visible"}
              aria-label={ctx.t("usage.toggle")}
            >
              <span className="flex items-center gap-2 whitespace-nowrap group-active:text-v2-text-text-muted">
                {compactCircle()}
                <span>{tokens}</span>
                {showCost && (
                  <>
                    <span aria-hidden="true" className="flex w-1.5 shrink-0 items-center justify-center">
                      ·
                    </span>
                    <span>{cost}</span>
                  </>
                )}
              </span>
            </Button>
          </Tooltip>
        </div>
      )
    ) : (
      usageMenu()
    ))
  )
}
