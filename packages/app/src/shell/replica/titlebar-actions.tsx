/** @jsxImportSource react */
import { useMemo } from "react"
import { createCNY, flashCostBreakdown } from "@aicraft/gui-plugins/context/cost"
import { Icon } from "@aicraft/ui/icon"
import { ProgressCircle } from "@aicraft/ui/progress-circle"
import { Tooltip } from "@aicraft/ui/tooltip"
import { base64Encode } from "@aicraft/util/encode"
import { useLanguage } from "@/runtime/i18n/language"
import { useGlobal } from "@/runtime/server/runtime"
import { useServers } from "@/runtime/server/registry"
import { SessionRouteKey, SessionStateKey } from "@/runtime/server/scope"
import { useLayout } from "@/shell/state/layout"
import { findSessionTab, useTabs } from "@/shell/tabs/tabs"
import { PerfMonitor } from "./perf-monitor"
const BUTTON =
  "flex shrink-0 items-center justify-center rounded-[var(--radius-control)] text-[var(--color-icon-secondary)] hover:bg-[var(--color-hover)] hover:text-[var(--color-icon-primary)] focus-visible:outline-none focus-visible:[box-shadow:inset_0_0_0_1px_var(--color-icon-secondary)] disabled:opacity-40 disabled:pointer-events-none"

/** The routed conversation's tab, the one the layout opens its side region for. */
function reviewTarget(layout: ReturnType<typeof useLayout>, tabs: ReturnType<typeof useTabs>) {
  const route = layout.route
  if (route.type !== "session") return
  return findSessionTab(tabs.store, route.server, route.sessionId)
}

/**
 * The review toggle that opens and closes the side region. It lives in the workspace bar while the region is
 * closed, and in the region's own head at its leading edge once it opens, so it always sits where the region is.
 */
export function ReviewToggle() {
  const language = useLanguage()
  const layout = useLayout()
  const tabs = useTabs()
  return (
    reviewTarget(layout, tabs) && (
      <Tooltip placement="bottom" value={language.t("command.review.toggle")}>
        <button
          type="button"
          data-session-only
          data-replica-control
          data-ui="titlebar-review"
          data-slot="session-review-toggle"
          className={`${BUTTON} size-7`}
          aria-label={language.t("command.review.toggle")}
          aria-expanded={tabs.region(reviewTarget(layout, tabs), "side")}
          aria-controls="review-panel"
          onClick={() =>
            tabs.setRegion(reviewTarget(layout, tabs), "side", !tabs.region(reviewTarget(layout, tabs), "side"))
          }
        >
          <Icon
            name={tabs.region(reviewTarget(layout, tabs), "side") ? "layout-right-full" : "layout-right"}
            size="small"
          />
        </button>
      </Tooltip>
    )
  )
}

/**
 * The context ring and the FPS meter ride whichever head is over the window's trailing edge: the workspace bar
 * while the side panel is closed, and the panel's own head once it opens, so they never sit in the empty strip
 * beside the panel.
 */
export function ReplicaTitlebarActions(props: { placement: "workspace" | "panel"; fps?: boolean }) {
  const language = useLanguage()
  const layout = useLayout()
  const global = useGlobal()
  const servers = useServers()
  const tabs = useTabs()
  const reviewTab = () => reviewTarget(layout, tabs)
  const reviewOpen = () => {
    const tab = reviewTab()
    return tab ? tabs.region(tab, "side") : false
  }

  // The ring, the token count and the spend are one control: clicking it opens the built-in context panel next
  // to the conversation, the same panel the plugin's own indicator opens.
  const openContext = () => {
    const route = layout.route
    if (route.type !== "session") return
    const session = global.serverCtx(route.server)?.data.session.get(route.sessionId)
    if (!session) return
    layout.panel.open(
      SessionStateKey.from(
        servers.scope(route.server),
        SessionRouteKey.fromRoute(base64Encode(session.location.directory), session.id),
      ),
      "context:main",
    )
    const tab = reviewTab()
    if (tab) tabs.setRegion(tab, "side", true)
  }

  // Shown beside the ring the way the reference reads: 15万 in Chinese, 150K in English.
  const compact = useMemo(
    () =>
      new Intl.NumberFormat(language.intl, {
        notation: "compact",
        maximumFractionDigits: 1,
      }),
    [language.intl],
  )
  const cny = useMemo(() => createCNY(language.intl), [language.intl])

  // Same accounting as the context panel: the recorded prompt size of the last usage, spend across the session family.
  const usage = () => {
    const route = layout.route
    if (route.type !== "session") return
    const ctx = global.serverCtx(route.server)
    const session = ctx?.data.session.get(route.sessionId)
    if (!ctx || !session) return
    const stats = session.stats
    if (!stats || stats.contextTokens === 0) return
    const directory = session.location.directory
    const model = session.model
      ? ctx.data.location.model
          .list(
            directory
              ? {
                  directory,
                }
              : undefined,
          )
          ?.findLast(
            (item) =>
              item.providerID === session.model!.providerID &&
              item.id === session.model!.id &&
              item.status !== "deprecated",
          )
      : undefined

    // Context occupancy is the prompt side only: output and reasoning are already spent, not resident in the next
    // request. This is what the context panel and its progress ring measure.
    const tokens = stats.contextTokens
    const family = ctx.data.session.family(session.id)
    const spend = flashCostBreakdown(
      session.parentID
        ? [session.tokens]
        : (family.length ? family : [session.id]).flatMap((id) => ctx.data.session.get(id)?.tokens ?? []),
    )
    return {
      tokens,
      cost: spend.total,
      usage: model?.limit.context ? Math.round((tokens / model.limit.context) * 100) : 0,
    }
  }
  // Read once per render: the chip, its tooltip and its glyph all describe the same reading.
  const reading = reviewOpen() ? undefined : usage()
  return (
    (props.placement === "workspace" ? !reviewOpen() : reviewOpen()) && (
      <>
        {/* The chip never sits in the panel's head: any open side region hides it, whichever tab it shows. */}
        {reading && (
          <Tooltip
            placement="bottom"
            value={
              <div className="flex flex-col gap-0.5 text-start">
                <span>
                  {language.t("replica.context.tokens")}:{" "}
                  {reading.tokens.toLocaleString(language.intl)}
                </span>
                <span>
                  {language.t("replica.context.cost")}: {cny(reading.cost)}
                </span>
                <span>
                  {language.t("replica.context.usage")}: {reading.usage}%
                </span>
              </div>
            }
          >
            <button
              type="button"
              data-ui="titlebar-context"
              data-replica-control
              data-session-only
              aria-label={language.t("replica.context.open")}
              className="flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2 text-[12px] leading-4 text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-selected)] hover:text-[var(--color-text-main)] focus-visible:outline-none focus-visible:[box-shadow:inset_0_0_0_1px_var(--color-border)]"
              onClick={openContext}
            >
              <ProgressCircle
                data-ui="titlebar-context-progress"
                appearance="indicator"
                size={14}
                strokeWidth={2}
                percentage={reading.usage}
                style={
                  {
                    "--progress-circle-background": "var(--color-border)",
                    "--progress-circle-progress": "var(--color-icon-secondary)",
                  } as React.CSSProperties
                }
              />
              <span data-ui="titlebar-context-tokens" className="shrink-0 tabular-nums">
                {compact.format(reading.tokens)}
              </span>
              <span className="shrink-0 tabular-nums text-[var(--color-text-tertiary)]">
                {cny(reading.cost)}
              </span>
            </button>
          </Tooltip>
        )}
        {/* Only the workspace bar carries the toggle while the region is closed; the region draws it in its own head. */}
        {props.placement === "workspace" && <ReviewToggle />}
        {props.fps !== false && layout.perfMonitor.enabled && <PerfMonitor />}
      </>
    )
  )
}
