/** @jsxImportSource react */
import { clsx } from "clsx"
import type { LocationRef, UsageLimitsInfo } from "@aicraft/client/promise"
import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { Loader } from "@aicraft/ui/loader"
import { type ReactNode, useEffect, useReducer } from "react"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useData } from "@/runtime/server/current"
import { useUsageFormat } from "./format"
import {
  type BudgetLabel,
  type BudgetNote,
  type BudgetRow,
  type Callout,
  type CurrentModel,
  type GoRow,
  type LimitAction,
  type UsageView,
  usageView,
} from "./limits"
import "./dialog.css"
/** The Usage dialog: the location's AI Craft Go allowance and Console budgets, refreshed when it opens. */
export function DialogUsage(props: {
  location: LocationRef
  /** The model in use, so a per-model budget shows this model's counter. */
  model?: CurrentModel
  /** The last request was refused because the workspace is out of credits. */
  credits?: boolean
  onSwitchModel?: () => void
}) {
  const data = useData()
  const language = useLanguage()
  const [state, setState] = useReducer(loadingReducer, {
    loading: true,
    failed: false,
  })
  const location = props.location
  const load = () => {
    setState({ type: "started" })
    data.location.usage.invalidate(location)
    data.location.usage
      .sync(location)
      .then(() => setState({ type: "succeeded" }))
      .catch(() => setState({ type: "failed" }))
  }
  useEffect(() => {
    load()
  }, [])
  const info = data.location.usage.limits(location)
  return info ? (
    <UsageDialogContent info={info} model={props.model} credits={props.credits} onSwitchModel={props.onSwitchModel} />
  ) : (
    <UsageFrame>
      <div className="flex min-h-[120px] items-center justify-center px-4 pb-4">
        {state.loading ? (
          <Loader />
        ) : state.failed ? (
          <div className="flex flex-col items-center gap-3">
            <span className="text-[length:var(--font-size-base)] leading-text-compact tracking-[-0.04px] text-v2-text-text-muted">
              {language.t("usage.error")}
            </span>
            <Button variant="contrast" onClick={load}>
              {language.t("usage.retry")}
            </Button>
          </div>
        ) : (
          <Panel gap={8}>
            <Item>
              <Line className="font-medium text-v2-text-text-base">{language.t("usage.signedOut.title")}</Line>
              <Line className="text-v2-text-text-muted">{language.t("usage.signedOut.body")}</Line>
            </Item>
          </Panel>
        )}
      </div>
    </UsageFrame>
  )
}

/** The dialog for usage limits already loaded. */
export function UsageDialogContent(props: {
  info: UsageLimitsInfo
  model?: CurrentModel
  credits?: boolean
  onSwitchModel?: () => void
}) {
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const format = useUsageFormat()
  const view = usageView(props.info, {
    model: props.model,
    credits: props.credits,
  })
  // The workspace name the copy interpolates. Absent when the limits came without one.
  const workspace = view.workspace ?? ""
  const vendors = (list: readonly string[]) =>
    new Intl.ListFormat(language.intl, {
      style: "long",
      type: "conjunction",
    }).format(list)
  const duration = (until: number) => {
    const minutes = Math.max(1, Math.floor((until - Date.now()) / 60_000))
    if (minutes >= 1_440)
      return language.t("usage.duration.days", {
        days: Math.floor(minutes / 1_440),
        hours: Math.floor((minutes % 1_440) / 60),
      })
    if (minutes >= 60)
      return language.t("usage.duration.hours", {
        hours: Math.floor(minutes / 60),
        minutes: minutes % 60,
      })
    return language.t("usage.duration.minutes", {
      minutes,
    })
  }
  const label = (value: BudgetLabel): string => {
    if (value.kind === "all") return language.t("usage.budget.all")
    if (value.kind === "each") return language.t("usage.budget.each")
    if (value.kind === "vendors") {
      const params = {
        vendors: vendors(value.vendors),
        price: value.price === undefined ? "" : format.money(value.price, "auto"),
      }
      if (value.price !== undefined)
        return language.t(value.each ? "usage.budget.vendorsPriceEach" : "usage.budget.vendorsPrice", params)
      return language.t(value.each ? "usage.budget.vendorsEach" : "usage.budget.vendors", params)
    }
    if (value.kind === "price")
      return language.t(value.each ? "usage.budget.priceEach" : "usage.budget.price", {
        price: format.money(value.price, "auto"),
      })
    const models =
      value.names.length > 2
        ? language.plural("usage.budget.modelsMore", value.names.length - 2, {
            first: value.names[0],
            second: value.names[1],
          })
        : vendors(value.names)
    return value.each
      ? language.t("usage.budget.modelsEach", {
          models,
        })
      : models
  }
  const scope = (row: BudgetRow) => {
    const params = {
      limit: format.money(row.limit, "auto"),
      workspace: workspace,
    }
    const amount = {
      you: row.perModel ? "usage.budget.youEach" : "usage.budget.you",
      everyone: row.perModel ? "usage.budget.everyoneEach" : "usage.budget.everyone",
      group: row.perModel ? "usage.budget.groupEach" : "usage.budget.group",
    } as const
    return [language.t(amount[row.sharing], params), ...row.notes.map((value) => note(value, row))].join(" · ")
  }
  const note = (value: BudgetNote, row: BudgetRow) => {
    if (value.kind === "runs-out-first") return language.t("usage.note.runsOutFirst")
    if (value.kind === "paused")
      return language.t("usage.note.paused", {
        label: label(row.label),
      })
    if (value.kind === "includes-web-search") return language.t("usage.note.webSearch")
    if (value.kind === "paused-by")
      return language.t(value.shared ? "usage.note.pausedByWorkspace" : "usage.note.pausedByBudget")
    return language.t("usage.note.currentModel", {
      model: value.name,
    })
  }
  const footerOf = (value: UsageView["footer"]) =>
    value.kind === "credits-only"
      ? language.t("usage.footer.creditsOnly", { workspace })
      : language.t(value.kind === "budgets-reset" ? "usage.footer.budgetsReset" : "usage.footer.resets", {
          time: format.time(value.resetsAt),
        })
  const footer = footerOf(view.footer)
  const callout = (value: Callout) => {
    if (value.kind === "credits")
      return {
        title: language.t("usage.callout.credits.title", {
          workspace: workspace,
        }),
        body: language.t("usage.callout.credits.body"),
      }
    const params = {
      workspace: workspace,
      time: format.time(value.resetsAt),
    }
    if (value.kind === "workspace")
      return {
        title: language.t("usage.callout.workspace.title"),
        body: language.t("usage.callout.workspace.body", params),
      }
    return {
      title: language.t("usage.callout.personal.title"),
      body: language.t("usage.callout.personal.body", params),
    }
  }
  const action = (value: LimitAction) => {
    if (value.kind === "other-models")
      return {
        title: language.t("usage.action.otherModels.title"),
        body:
          value.vendors.length > 0
            ? language.t("usage.action.otherModels.vendors", {
                vendors: vendors(value.vendors),
              })
            : language.t("usage.action.otherModels.body"),
      }
    const limit = format.money(value.limit, "auto")
    return {
      title:
        value.vendors.length > 0
          ? language.t("usage.action.each.titleVendors", {
              vendors: vendors(value.vendors),
            })
          : language.t("usage.action.each.title"),
      body: value.suggestion
        ? language.t("usage.action.each.suggestion", {
            limit,
            model: value.suggestion.name,
            left: format.money(value.suggestion.left),
          })
        : language.t("usage.action.each.body", {
            limit,
          }),
    }
  }
  const switchModel = () => {
    dialog.close()
    props.onSwitchModel?.()
  }
  return (
    <UsageFrame
      footer={
        <>
          <span className="flex h-7 min-w-0 flex-1 items-center">
            <Line className="text-v2-text-text-faint">{footer}</Line>
          </span>
          <Button
            variant="ghost"
            className="text-v2-text-text-muted!"
            onClick={() => platform.openExternal(props.info.workspace.usageURL)}
          >
            {language.t("usage.footer.details")}
          </Button>
        </>
      }
    >
      {view.callout &&
        (() => {
          const copy = callout(view.callout)
          return (
            <div data-slot="usage-callout" className="flex items-stretch gap-0.5 px-4">
              <div className="w-0.5 shrink-0 bg-v2-state-fg-danger" />
              <div className="flex flex-1 flex-col gap-1.5 rounded-r-md bg-v2-state-bg-danger p-3">
                <Line className="font-medium text-[var(--usage-reached)]">{copy.title}</Line>
                <p className="m-0 text-[length:var(--font-size-base)] leading-text-base tracking-[-0.04px] text-[var(--usage-reached)]">
                  {copy.body}
                </p>
              </div>
            </div>
          )
        })()}
      {view.go && (
        <Section label={language.t("usage.section.go")}>
          <Panel>
            {view.go.map((row, index) => (
              <>
                {index > 0 && <Divider />}
                <GoItem
                  row={row}
                  used={language.t("usage.go.used", {
                    percent: Math.round(row.percent),
                  })}
                >
                  {language.t("usage.go.resetsIn", {
                    duration: duration(row.resetsAt),
                  })}
                </GoItem>
              </>
            ))}
          </Panel>
        </Section>
      )}
      <Section label={language.t("usage.section.console")} badge={view.workspace} dimmed={view.dimmed}>
        {view.budgets.length > 0 ? (
          <Panel>
            {view.budgets.map((row, index) => (
              <>
                {index > 0 && <Divider />}
                <Item>
                  <div className="flex items-start justify-between self-stretch">
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <Line className="font-medium text-v2-text-text-base">{label(row.label)}</Line>
                      <p className="m-0 text-[length:var(--font-size-base)] leading-text-compact tracking-[-0.04px] text-v2-text-text-muted">
                        {scope(row)}
                      </p>
                    </div>
                    <Spend
                      status={
                        row.reached
                          ? language.t("usage.budget.reached")
                          : language.t("usage.budget.left", {
                              amount: format.money(row.left),
                            })
                      }
                      reached={row.reached}
                    >
                      {row.reached
                        ? language.t("usage.budget.spentOf", {
                            spent: format.money(row.spent),
                            limit: format.money(row.limit, "auto"),
                          })
                        : language.t("usage.budget.of", {
                            limit: format.money(row.limit, "auto"),
                          })}
                    </Spend>
                  </div>
                  <Track fill={row.fill} reached={row.reached} />
                </Item>
              </>
            ))}
            {view.action &&
              (() => {
                const copy = action(view.action)
                return (
                  <div className="flex items-center gap-4 self-stretch px-4">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <Line className="font-medium text-v2-text-text-base">{copy.title}</Line>
                      <p className="m-0 text-[length:var(--font-size-base)] leading-text-base tracking-[-0.04px] text-v2-text-text-muted">
                        {copy.body}
                      </p>
                    </div>
                    <Button variant="neutral" onClick={switchModel}>
                      {language.t("usage.action.switch")}
                    </Button>
                  </div>
                )
              })()}
          </Panel>
        ) : (
          <Panel gap={8}>
            <Item>
              <Line className="font-medium text-v2-text-text-base">{language.t("usage.empty.title")}</Line>
              <Line className="text-v2-text-text-muted">
                {language.t("usage.empty.body", {
                  workspace: workspace,
                })}
              </Line>
            </Item>
          </Panel>
        )}
      </Section>
    </UsageFrame>
  )
}
function UsageFrame(props: { children: ReactNode; footer?: ReactNode }) {
  const language = useLanguage()
  return (
    <Dialog fit>
      <div data-component="usage-dialog" className="flex flex-col self-stretch">
        <DialogHeader>
          <DialogTitleGroup title={language.t("usage.title")} />
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">{props.children}</div>
        </DialogBody>
        {props.footer && <DialogFooter>{props.footer}</DialogFooter>}
      </div>
    </Dialog>
  )
}
function Section(props: { label: string; badge?: string; dimmed?: boolean; children: ReactNode }) {
  return (
    <div
      className={clsx("flex flex-col gap-3", {
        "opacity-60": props.dimmed,
      })}
    >
      <div className="flex items-center gap-2 pr-5 pl-4">
        <Line className="text-v2-text-text-muted">{props.label}</Line>
        {props.badge && (
          <span className="flex h-4 items-center rounded-sm bg-v2-background-bg-layer-03 px-1 text-[length:var(--font-size-x-small)] leading-text-tight font-medium tracking-[0.05px] text-v2-text-text-muted">
            {props.badge}
          </span>
        )}
      </div>
      <div className="flex flex-col px-3">{props.children}</div>
    </div>
  )
}
function Panel(props: { gap?: 8 | 16; children: ReactNode }) {
  return (
    <div
      className={clsx("flex flex-col self-stretch rounded-lg border-[0.5px] border-v2-border-border-base bg-v2-background-bg-base py-4", {
        "gap-2": props.gap === 8,
        "gap-4": props.gap !== 8,
      })}
    >
      {props.children}
    </div>
  )
}
function Item(props: { children: ReactNode }) {
  return <div className="flex flex-col gap-4 self-stretch px-4">{props.children}</div>
}
function Divider() {
  return <div className="h-[0.5px] shrink-0 self-stretch bg-v2-border-border-base" />
}

/** One line of 13px text that truncates rather than wraps. */
function Line(props: { className?: string; children: ReactNode }) {
  return (
    <span
      className={`min-w-0 truncate text-[length:var(--font-size-base)] leading-text-compact tracking-[-0.04px] ${props.className ?? ""}`}
    >
      {props.children}
    </span>
  )
}
function GoItem(props: { row: GoRow; used: string; children: ReactNode }) {
  const language = useLanguage()
  return (
    <Item>
      <div className="flex items-center justify-between self-stretch">
        <Line className="font-medium text-v2-text-text-base">{language.t(`usage.go.${props.row.window}`)}</Line>
        <Spend status={props.used} reached={props.row.limited}>
          {props.children}
        </Spend>
      </div>
      <Track fill={props.row.percent / 100} reached={props.row.limited} />
    </Item>
  )
}
function Spend(props: { status: string; reached: boolean; children: ReactNode }) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Line
        className={`font-medium tabular-nums ${props.reached ? "text-[var(--usage-reached)]" : "text-v2-text-text-base"}`}
      >
        {props.status}
      </Line>
      <svg width="3" height="3" viewBox="0 0 3 3" aria-hidden="true" className="shrink-0 text-v2-icon-icon-muted">
        <circle cx="1.5" cy="1.5" r="0.5625" fill="currentColor" />
      </svg>
      <Line className="text-v2-text-text-muted">{props.children}</Line>
    </div>
  )
}
function Track(props: { fill: number; reached: boolean }) {
  return (
    <div className="flex h-2 items-center self-stretch overflow-hidden rounded-sm bg-v2-background-bg-layer-03">
      <div
        className={clsx("h-2", {
          "bg-v2-background-bg-inverse": !props.reached,
          "bg-[var(--usage-reached)]": props.reached,
        })}
        style={{
          width: `${Math.max(0, Math.min(1, props.fill)) * 100}%`,
        }}
      />
    </div>
  )
}

/** The first load shows a spinner; a retry replaces a failure with a spinner again. */
function loadingReducer(state: { loading: boolean; failed: boolean }, event: { type: "started" | "succeeded" | "failed" }) {
  if (event.type === "started") return { loading: true, failed: false }
  if (event.type === "succeeded") return { loading: false, failed: false }
  return { loading: false, failed: true }
}
