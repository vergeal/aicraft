/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import { ReactNode, UIEvent, useEffect, useMemo, useRef, useState } from "react"
import { useResizeObserver } from "@aicraft/ui/react"
import { checksum } from "@aicraft/util/encode"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Button } from "@aicraft/ui/button"
import { Tooltip } from "@aicraft/ui/tooltip"
import { Accordion } from "@aicraft/ui/accordion"
import { StickyAccordionHeader } from "@aicraft/ui/sticky-accordion-header"
import { showToast } from "@aicraft/ui/toast"
import { useI18n } from "@aicraft/ui/context/i18n"
import { File } from "@aicraft/session-ui/file"
import { Markdown } from "@aicraft/session-ui/markdown"
import type { SessionMessageAssistant, SessionMessageInfo } from "@aicraft/client/promise"
import { lastAssistantWithUsage } from "@aicraft/client/solid"
import { useQuery } from "@tanstack/react-query"
import { usePlugin, type MountedSession } from "@aicraft/aix/gui"
import { catalogModel, syncCatalog } from "./catalog"
import { createCNY, createCostAmount, createUSD, flashCostBreakdown, flashCostCNY, flashPrice } from "./cost"
import { fetchSessionExport, sessionExportFilename } from "./export"
import { createSessionContextFormatter } from "./format"
import { CompactionChart } from "./compaction-chart"
import * as Popover from "@radix-ui/react-popover"
import ContextAssembly from "./assembly"

/** A finished step carries the usage the ledger prices; steps still streaming are left out. */
type Assistant = SessionMessageAssistant & {
  tokens: NonNullable<SessionMessageAssistant["tokens"]>
}
function isAssistant(message: SessionMessageInfo): message is Assistant {
  return message.type === "assistant" && message.tokens !== undefined
}

/** Sums the per-source character sizes the composer records on an assistant message's `context` metadata. */
function sumContextChars(
  metadata:
    | {
        context?: unknown
      }
    | undefined,
): number {
  const sources = metadata?.context
  if (!Array.isArray(sources)) return 0
  return sources.reduce((sum: number, source) => sum + (Number.isFinite(source?.chars) ? source.chars : 0), 0)
}
type Step = {
  message: Assistant
  tokens: NonNullable<SessionMessageAssistant["tokens"]>
  started: number
  /** Wall-clock duration of the step, when it finished. */
  duration: number | undefined
  /** Time to the first streamed content, when the server reported it. */
  ttft: number | undefined
  /** Output tokens per second over the streaming window. */
  rate: number | undefined
  failed: boolean
  retried: boolean
  truncated: boolean
  /** The user message that opened this turn; the timeline row's `data-message-id`. */
  anchor: string | undefined
}

/** One assistant step as a ledger row. */
function stepOf(message: Assistant, anchor: string | undefined): Step {
  const tokens = message.tokens
  const started = message.time.created
  const completed = message.time.completed
  const streamed = message.time.streamed
  const duration = completed === undefined ? undefined : completed - started
  const ttft = streamed === undefined ? undefined : streamed - started
  const stream = completed !== undefined && streamed !== undefined ? completed - streamed : undefined
  return {
    message,
    tokens,
    started,
    duration,
    ttft,
    rate: stream !== undefined && stream > 0 ? (tokens.output / stream) * 1000 : undefined,
    failed: message.error !== undefined || message.finish === "error",
    retried: message.retry !== undefined,
    truncated: message.finish === "length",
    anchor,
  }
}
const sectionLabel = "text-[12px] font-[530] text-v2-text-text-muted"
const card = "rounded-[10px] border border-v2-border-border-muted bg-v2-background-bg-layer-01"
const callGrid = "54px minmax(0,1.4fr) minmax(0,1.4fr) minmax(0,1fr) 74px 44px 62px 44px"
const callColumns = {
  wide: {
    grid: callGrid,
    duration: true,
    cost: true,
    status: true,
  },
  medium: {
    grid: "54px minmax(0,1.4fr) minmax(0,1.4fr) minmax(0,1fr) 74px 44px 62px",
    duration: true,
    cost: true,
    status: false,
  },
  narrow: {
    grid: "54px minmax(0,1.4fr) minmax(0,1.4fr) minmax(0,1fr) 62px 62px",
    duration: false,
    cost: true,
    status: false,
  },
  tight: {
    grid: "54px minmax(0,1.4fr) minmax(0,1.4fr) minmax(0,1fr) 58px",
    duration: false,
    cost: false,
    status: false,
  },
}
const callColumnsAt = (width: number) => {
  if (width >= 470) return callColumns.wide
  if (width >= 420) return callColumns.medium
  if (width >= 340) return callColumns.narrow
  return callColumns.tight
}
function Tile(props: { label: string; value: ReactNode; sub: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 bg-v2-background-bg-base px-2.5 py-2.5">
      <div className="text-[11px] leading-4 text-v2-text-text-faint">{props.label}</div>
      <div className="text-[16px] font-[590] leading-5 tabular-nums tracking-[-0.02em] text-v2-text-text-base">
        {props.value}
      </div>
      <div className="text-[10.5px] leading-4 text-v2-text-text-faint">{props.sub}</div>
    </div>
  )
}
function Field(props: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10.5px] text-v2-text-text-faint">{props.label}</span>
      <span className="text-[12px] tabular-nums text-v2-text-text-base">{props.value}</span>
    </div>
  )
}

// The estimate behind a locally priced total, as the three lines a Flash invoice has.
function PriceDetails(props: { breakdown: ReturnType<typeof flashCostBreakdown> | undefined; cost: string }) {
  const ctx = usePlugin()
  const i18n = useI18n()
  const cny = useMemo(() => createCNY(i18n.locale()), [i18n.locale()])
  const number = useMemo(() => new Intl.NumberFormat(i18n.locale()), [i18n.locale()])
  const priceRow = (
    label: string,
    line: {
      tokens: number
      amount: number
    },
    price: number,
  ) => (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12px] leading-4 text-v2-text-text-muted">{label}</span>
        <span className="text-[12px] leading-4 tabular-nums text-v2-text-text-base">{cny(line.amount)}</span>
      </div>
      <span className="text-[11px] leading-4 tabular-nums text-v2-text-text-faint">
        {ctx.t("usage.breakdown.rate", {
          tokens: number.format(line.tokens),
          price: number.format(price),
        })}
      </span>
    </div>
  )
  return (
    <Popover.Root>
      <Tooltip value={<span>{ctx.t("usage.breakdown.open")}</span>} placement="top">
        <Popover.Trigger asChild>
          <IconButton
            variant="ghost-muted"
            size="small"
            icon={<Icon name="circle-exclamation" className="size-3.5" />}
            style={{
              width: "16px",
              height: "16px",
              color: "var(--v2-text-text-faint)",
            }}
            aria-label={ctx.t("usage.breakdown.open")}
          />
        </Popover.Trigger>
      </Tooltip>
      {createPortal(
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={6}
          className="z-50 w-[268px] max-w-[calc(100vw-16px)] rounded-[10px] p-3 outline-none"
          style={{
            background: "var(--v2-background-bg-layer-01)",
            boxShadow: "var(--v2-elevation-floating)",
          }}
          aria-label={ctx.t("usage.breakdown")}
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-[13px] font-[530] leading-[18px] text-v2-text-text-base">
                {ctx.t("usage.breakdown")}
              </span>
              <span className="text-[11px] leading-4 text-v2-text-text-faint">{ctx.t("usage.breakdown.source")}</span>
            </div>
            <div className="flex flex-col gap-2">
              {(() => {
                const breakdown = props.breakdown
                if (!breakdown) return null
                return (
                  <>
                    {priceRow(ctx.t("usage.breakdown.input"), breakdown.input, flashPrice.input)}
                    {priceRow(ctx.t("usage.breakdown.cacheRead"), breakdown.cacheRead, flashPrice.cacheRead)}
                    {priceRow(ctx.t("usage.breakdown.output"), breakdown.output, flashPrice.output)}
                  </>
                )
              })()}
            </div>
            <div className="h-px bg-v2-border-border-muted" />
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13px] font-[530] text-v2-text-text-base">{ctx.t("usage.breakdown.total")}</span>
              <span className="text-[13px] font-[530] tabular-nums text-v2-text-text-base">{props.cost}</span>
            </div>
            <p className="text-[11px] leading-4 text-v2-text-text-faint">{ctx.t("usage.breakdown.offPeak")}</p>
          </div>
        </Popover.Content>,
        document.body,
      )}
    </Popover.Root>
  )
}
function RawMessageContent(props: { message: SessionMessageInfo; onRendered: () => void }) {
  // 原始转录随流式输出增长；冻结首渲染会把这条消息的内容停在第一次序列化的样子。
  const file = useMemo(() => {
    const contents = JSON.stringify(props.message, null, 2)
    return {
      name: `${props.message.type}-${props.message.id}.json`,
      contents,
      cacheKey: checksum(contents),
    }
  }, [props.message])
  return (
    <File
      mode="text"
      file={file}
      overflow="wrap"
      className="select-text"
      onRendered={() => requestAnimationFrame(props.onRendered)}
    />
  )
}
function RawMessage(props: {
  message: SessionMessageInfo
  onRendered: () => void
  time: (value: number | undefined) => string
}) {
  return (
    <Accordion.Item value={props.message.id}>
      <StickyAccordionHeader>
        <Accordion.Trigger>
          <div className="flex items-center justify-between gap-2 w-full">
            <div className="min-w-0 truncate">
              {props.message.type} <span className="text-text-base">• {props.message.id}</span>
            </div>
            <div className="flex items-center gap-3">
              <div className="shrink-0 text-12-regular text-text-weak">{props.time(props.message.time.created)}</div>
              <Icon name="chevron-grabber-vertical" size="small" className="shrink-0 text-text-weak" />
            </div>
          </div>
        </Accordion.Trigger>
      </StickyAccordionHeader>
      <Accordion.Content className="bg-background-base">
        <div className="p-3">
          <RawMessageContent message={props.message} onRendered={props.onRendered} />
        </div>
      </Accordion.Content>
    </Accordion.Item>
  )
}

/** The recent calls' output rate, with the session average as a dashed baseline. */
function Sparkline(props: { rates: readonly number[]; baseline: number | undefined }) {
  // The stats tile is a grid cell, so the line follows the cell's real width instead of a fixed 120px.
  const [plot, setPlot] = useState<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(120)
  useResizeObserver(
    () => [plot],
    () => {
      if (plot) setWidth(plot.clientWidth)
    },
  )
  const geometry = useMemo(() => {
    const rates = props.rates
    if (rates.length < 2) return
    const values = props.baseline === undefined ? rates : [...rates, props.baseline]
    const max = Math.max(...values)
    const min = Math.min(...values)
    const span = Math.max(max - min, 1)
    const full = width
    const height = 26
    const y = (value: number) => height - ((value - min) / span) * (height - 4) - 2
    const points = rates
      .map((rate, index) => `${((index / (rates.length - 1)) * full).toFixed(1)},${y(rate).toFixed(1)}`)
      .join(" ")
    const low = Math.min(...rates)
    return {
      width: full,
      points,
      baselineY: props.baseline === undefined ? undefined : y(props.baseline),
      lowX: (rates.indexOf(low) / (rates.length - 1)) * full,
      lowY: y(low),
    }
  }, [width, props.rates, props.baseline])
  return (
    geometry && (
      <div ref={setPlot} className="w-full">
        <svg
          width={geometry.width}
          height="26"
          viewBox={`0 0 ${geometry.width} 26`}
          className="block overflow-visible"
          aria-hidden="true"
        >
          {geometry.baselineY && (
            <line
              x1="0"
              y1={geometry.baselineY}
              x2={geometry.width}
              y2={geometry.baselineY}
              stroke="var(--v2-border-border-strong)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
          )}
          <polyline
            points={geometry.points}
            fill="none"
            stroke="var(--v2-text-text-muted)"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx={geometry.lowX} cy={geometry.lowY} r="2.5" fill="var(--v2-state-fg-danger)" />
        </svg>
      </div>
    )
  )
}
const emptyMessages: SessionMessageInfo[] = []
export default function SessionContextTab(props: { session: MountedSession }) {
  const ctx = usePlugin()
  const layout = ctx.layout
  const system = ctx.system
  const i18n = useI18n()
  const data = () => props.session.server.data
  syncCatalog(() => props.session)
  // 会话信息（时间、撤销边界）随每次回复更新，读的是当前快照而不是首渲染的那份。
  const info = props.session.id ? data().session.get(props.session.id) : undefined

  // The store holds only the pages the timeline has scrolled to, so every statistic below would describe
  // the tail of the session rather than the session: the cost, the message count, the prompt-history
  // chart and the occupancy figures would all move as the reader scrolls up. Pull the whole transcript
  // once per session, so a number here means the same thing whatever is on screen. A cached panel view
  // swaps sessions without remounting, which is why this follows the id rather than running on mount.
  const sessionID = props.session.id
  useEffect(() => {
    if (!sessionID || !data().session.message.more(sessionID)) return
    void data()
      .session.message.loadMore(sessionID, {
        all: true,
      })
      .catch(() => undefined)
  }, [sessionID])

  // Whole-Session totals, read from the server in one aggregate. This replaces folding the loaded
  // transcript: the store holds only the pages the timeline has scrolled to, so every figure derived
  // from it described the tail of the conversation and moved as the reader scrolled up.
  const totalsQuery = useQuery({
    queryKey: ["context-window", props.session.server.id, sessionID],
    enabled: !!sessionID,
    queryFn: async () => {
      if (!sessionID) return undefined
      return await props.session.server.client.experimental.session.contextWindow({
        sessionID,
      })
    },
  })
  const totals = totalsQuery.data

  /** Rows a panel number should use: the whole Session once the read lands, the loaded page before that. */
  const scope = useMemo(() => totals, [totals])
  const messages = (() => {
    const id = props.session.id
    if (!id) return emptyMessages
    return data().session.message.list(id)
  })()

  // The raw transcript lists every loaded message, one accordion item each. A collapsed `<details>` still renders its
  // subtree, so each cached session view kept a full copy of it while the reader never saw it.
  const [rawOpen, setRawOpen] = useState(false)
  const rawPage = 50
  const [rawShown, setRawShown] = useState(rawPage)
  const formatter = useMemo(() => createSessionContextFormatter(i18n.locale()), [i18n.locale()])
  const cny = useMemo(() => createCNY(i18n.locale()), [i18n.locale()])
  const usd = useMemo(() => createUSD(i18n.locale()), [i18n.locale()])
  const sessionDuration = useMemo(() => {
    const current = info
    if (!current) return undefined
    return current.time.updated - current.time.created
  }, [info])

  // One row per completed step, oldest first, cut at the undo boundary like the header's counter.
  const steps = useMemo(() => {
    const list = messages
    const boundary = info?.revert?.messageID
    const end = boundary ? list.findIndex((message) => message.id === boundary) : list.length
    if (end === -1) return []
    return list.slice(0, end).reduce<{
      anchor: string | undefined
      rows: Step[]
    }>(
      (state, message) => {
        if (message.type === "user") state.anchor = message.id
        if (isAssistant(message)) state.rows.push(stepOf(message, state.anchor))
        return state
      },
      {
        anchor: undefined,
        rows: [],
      },
    ).rows
  }, [messages, info])
  const calls = useMemo(() => [...steps].reverse(), [steps])
  const summary = useMemo(() => {
    const all = steps
    const failed = all.filter((step) => step.failed).length
    const slow = all.filter((step) => (step.duration ?? 0) >= 10_000).length
    return {
      total: all.length,
      failed,
      slow,
      success: all.length ? Math.round(((all.length - failed) / all.length) * 100) : 100,
    }
  }, [steps])
  const [filter, setFilter] = useState<"all" | "failed" | "slow">("all")

  // One row per call, and a long session has hundreds. Render the newest page first and let the reader pull the
  // rest, so opening the panel never builds the whole table at once.
  const callsPage = 10
  const [callsShown, setCallsShown] = useState(callsPage)
  const revealCalls = (mode: "all" | "failed" | "slow") => {
    setFilter(mode)
    setCallsShown(callsPage)
  }
  const shownCalls = useMemo(() => {
    const mode = filter
    if (mode === "failed") return calls.filter((step) => step.failed)
    if (mode === "slow") return calls.filter((step) => (step.duration ?? 0) >= 10_000)
    return calls
  }, [calls])
  const [openCall, setOpenCall] = useState<string>()
  const toggleCall = (id: string) => setOpenCall(openCall === id ? undefined : id)

  // The side panel is resizable, so the call table measures the row it actually has and
  // hides columns in order of how little they cost the reader, instead of trusting a
  // fixed template that clips every token count once the panel narrows.
  const [callTable, setCallTable] = useState<HTMLDivElement | null>(null)
  const [callWidth, setCallWidth] = useState(0)
  useResizeObserver(
    () => [callTable],
    () => {
      if (callTable) setCallWidth(callTable.clientWidth)
    },
  )
  const callLayout = callColumnsAt(callWidth)
  const callAmount = useMemo(() => createCostAmount(i18n.locale()), [i18n.locale()])

  // Amounts carry no currency mark; the column header names it instead, so the same cell
  // reads correctly whether the row bills in USD from the provider or in the local estimate.
  const callCurrency = () => spend?.currency ?? "CNY"
  const callCost = (call: Step) => callAmount(call.message.cost ? call.message.cost : flashCostCNY([call.tokens]))

  // Same step as the header ring: after the last completed compaction and before an undo boundary.
  // Context occupancy is the prompt side only — output and reasoning are already spent, not resident.
  const context = useMemo(() => {
    const message = lastAssistantWithUsage(messages, info?.revert?.messageID)
    if (!message) return
    const entry = catalogModel(props.session, message.model)
    const used = message.tokens.input + message.tokens.cache.read + message.tokens.cache.write
    const limit = entry?.model?.limit.context
    // The reply room the next request keeps, as the runner fits it: the model's output allowance, capped
    // by what the prompt leaves. Mirrors `SessionModelRequest.outputLimit`, which a GUI plugin cannot
    // import; both sides must agree or the bar shows room the request will not actually get.
    const outputLimit = (() => {
      if (!entry?.model || !limit || limit <= 0) return entry?.model?.limit.output ?? 0
      const requested = Math.min(entry.model.limit.output > 0 ? entry.model.limit.output : 32_000, 256_000)
      const room = Math.floor(limit * (1 - 0.01)) - used
      return Math.min(requested, Math.max(1_024, room))
    })()
    return {
      message,
      tokens: message.tokens,
      used,
      input: message.tokens.input,
      cache: message.tokens.cache.read,
      cacheWrite: message.tokens.cache.write,
      limit,
      outputLimit,
      pct: limit ? Math.round((used / limit) * 100) : null,
      providerLabel: entry?.provider.name ?? message.model.providerID,
      modelLabel: entry?.model?.name ?? message.model.id,
    }
  }, [messages, info])

  // The occupancy bar answers "how much of the prompt was cached", which says nothing about what actually fills the
  // window. This splits the prompt side by what produced it, weighting each part by its character share — the provider
  // only reports the total, so the split is an estimate derived from that total.
  const composition = useMemo(() => {
    const list = messages
    const last = lastAssistantWithUsage(list, info?.revert?.messageID)
    const used = context?.used
    if (!last || !used) return
    const boundary = list.findIndex((message) => message.id === last.id)
    const upTo = boundary >= 0 ? list.slice(0, boundary + 1) : list
    const weight = {
      system: 0,
      history: 0,
      tools: 0,
    }
    for (const message of upTo) {
      if (message.type === "system") weight.system += message.text.length
      else if (message.type === "user") weight.history += message.text.length
      else if (message.type === "skill") weight.history += message.text.length
      else if (message.type === "shell") weight.tools += message.command.length + (message.output?.output.length ?? 0)
      else if (message.type === "assistant") {
        for (const part of message.content) {
          if (part.type === "text" || part.type === "reasoning") weight.history += part.text.length
          else if (part.type === "tool") weight.tools += JSON.stringify(part.state).length
        }
      }
    }

    // The loaded transcript page often starts after the system messages, so their text is missing here. Every
    // assistant step echoes the system prompt it sent, and that size is what the window actually holds.
    const sent = sumContextChars(last.metadata)
    if (sent > 0) weight.system = sent
    const total = weight.system + weight.history + weight.tools
    if (!total) return
    const parts: Array<{
      key: "window.compositionSystem" | "window.compositionHistory" | "window.compositionTools"
      value: number
    }> = [
      {
        key: "window.compositionSystem",
        value: weight.system,
      },
      {
        key: "window.compositionHistory",
        value: weight.history,
      },
      {
        key: "window.compositionTools",
        value: weight.tools,
      },
    ]
    return parts.flatMap((part) =>
      part.value > 0
        ? [
            {
              key: part.key,
              percent: (part.value / total) * 100,
              tokens: Math.round((part.value / total) * used),
            },
          ]
        : [],
    )
  }, [messages, info, context])
  const perTurnTokens = useMemo(() => {
    const current = context
    // The step count comes from the whole Session, so the per-turn figure does not drift as the
    // timeline loads older pages; the loaded rows are only a fallback before the read lands.
    const count = scope?.steps ?? steps.length
    if (!current?.used || !count) return
    return current.used / count
  }, [context, scope, steps])
  const remainingTurns = useMemo(() => {
    const current = context
    const perTurn = perTurnTokens
    if (!current?.limit || !perTurn) return
    return Math.max(0, Math.floor((current.limit - current.used) / Math.max(1, perTurn)))
  }, [context, perTurnTokens])
  const perTurnText = useMemo(() => {
    const perTurn = perTurnTokens
    if (perTurn === undefined) return "—"
    return formatter.compact(Math.round(perTurn))
  }, [perTurnTokens, formatter])

  // Everything this session spent on the output side. Output and reasoning are not part of
  // the window's occupancy, so they are summed here instead of filling a bar segment. The whole-Session
  // totals come from the server aggregate; the loaded rows are only the fallback before it lands.
  const spentTokens = useMemo(() => {
    const whole = scope
    if (whole)
      return {
        output: whole.tokens.output,
        reasoning: whole.tokens.reasoning,
      }
    return steps.reduce(
      (total, step) => ({
        output: total.output + step.tokens.output,
        reasoning: total.reasoning + step.tokens.reasoning,
      }),
      {
        output: 0,
        reasoning: 0,
      },
    )
  }, [scope, steps])
  const rateStats = useMemo(() => {
    const rates = steps.flatMap((step) => (step.rate === undefined ? [] : [step.rate]))
    if (rates.length === 0) return
    return {
      rates,
      avg: rates.reduce((total, rate) => total + rate, 0) / rates.length,
      last: rates[rates.length - 1]!,
      low: Math.min(...rates),
    }
  }, [steps])

  // A root session's spend includes its subagent sessions; a subagent's is its own. The figures live in the session
  // store and grow with every reply, so they are read here rather than frozen at the first render.
  const spend = (() => {
    const id = props.session.id
    if (!id) return
    const session = data().session.get(id)
    if (!session) return
    const family = data().session.family(id)
    const ids = session.parentID ? [id] : family.length ? family : [id]
    const members = ids.flatMap((member) => data().session.get(member) ?? [])
    const billed = members.reduce((total, member) => total + member.cost, 0)
    if (billed > 0)
      return {
        amount: billed,
        currency: "USD" as const,
        estimated: false,
      }
    const tokens = members.flatMap((member) => member.tokens)
    return {
      amount: flashCostCNY(tokens),
      currency: "CNY" as const,
      estimated: true,
    }
  })()
  // `spend` 每次渲染都是新对象，memo 在这里只会白算；直接求值。
  const costText = spend ? (spend.currency === "USD" ? usd(spend.amount) : cny(spend.amount)) : "—"
  const costSource = spend
    ? ctx.t(spend.estimated ? "stats.costEstimated" : "stats.costActual")
    : ctx.t("stats.costUnpriced")
  const breakdown = (() => {
    const id = props.session.id
    if (!id) return
    const session = data().session.get(id)
    if (!session) return
    if (session.parentID) return flashCostBreakdown([session.tokens])
    const family = data().session.family(id)
    return flashCostBreakdown(
      (family.length ? family : [id]).flatMap((member) => data().session.get(member)?.tokens ?? []),
    )
  })()

  // The Session's own size, not the loaded page's: these two numbers were the visible edge of reading
  // the transcript store, growing as the reader scrolled up.
  const counts = useMemo(() => {
    const whole = scope
    if (whole)
      return {
        loaded: whole.messages,
        turns: whole.turns,
      }
    const all = messages
    const user = all.reduce((count, message) => count + (message.type === "user" ? 1 : 0), 0)
    return {
      loaded: all.length,
      turns: user,
    }
  }, [scope, messages])
  const systemPrompt = useMemo(() => {
    const system = messages.findLast((message) => message.type === "system")?.text
    if (!system) return
    const trimmed = system.trim()
    if (!trimmed) return
    return trimmed
  }, [messages])
  const parent = (() => {
    const id = props.session.id
    if (!id) return
    const session = data().session.get(id)
    if (!session?.parentID) return
    return {
      id: session.parentID,
      title: data().session.get(session.parentID)?.title ?? session.parentID,
    }
  })()
  const children = (() => {
    const id = props.session.id
    if (!id) return []
    const session = data().session.get(id)
    if (!session || session.parentID) return []
    return data()
      .session.family(id)
      .flatMap((childID) => {
        if (childID === id) return []
        const child = data().session.get(childID)
        if (!child) return []
        return [
          {
            id: childID,
            title: child.title ?? childID,
            cost: child.cost,
            running: (child.time.busy ?? 0) > (child.time.idle ?? 0),
          },
        ]
      })
  })()
  // `children` 每次渲染都是新数组，memo 只会白算；直接求值。
  const childrenSpend = (() => {
    const total = children.reduce((sum, child) => sum + child.cost, 0)
    if (total > 0) return usd(total)
    const tokens = children.flatMap((child) => data().session.get(child.id)?.tokens ?? [])
    return cny(flashCostCNY(tokens))
  })()
  const openSession = (id: string) => {
    ctx.tabs.open(
      {
        server: props.session.server.id,
        id,
      },
      {
        focus: true,
      },
    )
  }

  // The window as the budget the composer card draws: the prompt takes what it takes (split by the same character
  // weights), the reply keeps the model's output limit, and everything left is the buffer requests stay under.
  const barSegments = useMemo(() => {
    const current = context
    if (!current?.limit) return
    const prompt = Math.min(current.used, current.limit)
    // The reply's reservation, not the output already spent: the same formula the runner fits the
    // request to (`SessionModelRequest.outputLimit`), so the bar shows the room the next reply keeps.
    const reserve = Math.min(Math.min(current.outputLimit, current.limit), Math.max(current.limit - prompt, 0))
    const weights = composition
    const part = (key: "System" | "History" | "Tools") =>
      weights?.find((item) => item.key === `window.composition${key}`)?.tokens ?? 0
    return {
      system: (part("System") / current.limit) * 100,
      history: (part("History") / current.limit) * 100,
      toolResults: (part("Tools") / current.limit) * 100,
      output: (reserve / current.limit) * 100,
      safety: ((current.limit - prompt - reserve) / current.limit) * 100,
      level:
        current.pct !== null && current.pct >= 90
          ? "danger"
          : current.pct !== null && current.pct >= 70
            ? "warn"
            : "normal",
    }
  }, [context, composition])

  // The window's occupancy palette, chosen once per level instead of a chained ternary in each style prop.
  const levelPaint = useMemo(() => {
    const level = barSegments?.level
    if (level === "danger")
      return {
        surface: "var(--v2-state-bg-danger)",
        tone: "var(--v2-state-fg-danger)",
        bar: "var(--v2-state-fg-danger)",
      }
    if (level === "warn")
      return {
        surface: "var(--v2-state-bg-warning)",
        tone: "var(--v2-state-fg-warning)",
        bar: "var(--v2-state-fg-warning)",
      }
    return {
      surface: "var(--v2-background-bg-layer-02)",
      tone: "var(--v2-text-text-base)",
      bar: "var(--v2-background-bg-accent)",
    }
  }, [barSegments])
  const exportSession = async () => {
    const sessionID = props.session.id
    if (!sessionID) return
    try {
      const data = await fetchSessionExport({
        sessionID,
        api: props.session.server.client,
      })
      const filename = sessionExportFilename(data.info)
      if (
        !(await system.save({
          name: filename,
          content: JSON.stringify(data, null, 2),
        }))
      )
        return
      showToast({
        variant: "success",
        // The toast renders its icon as a child, not at this imperative call site.
        icon: () => <Icon name="circle-check" />,
        title: ctx.t("export.success.title"),
        description: ctx.t("export.success.description", {
          filename,
        }),
      })
    } catch (err) {
      showToast({
        variant: "error",
        title: ctx.t("export.failed.title"),
        description: err instanceof Error ? err.message : ctx.t("export.failed.description"),
      })
    }
  }
  const [scroll, setScroll] = useState<HTMLDivElement | null>(null)
  let frame: number | undefined
  let pending:
    | {
        x: number
        y: number
      }
    | undefined
  const restoreScroll = () => {
    const el = scroll
    if (!el) return
    const s = layout.scroll.get(props.session, "context")
    if (!s) return
    if (el.scrollTop !== s.y) el.scrollTop = s.y
    if (el.scrollLeft !== s.x) el.scrollLeft = s.x
  }
  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    pending = {
      x: event.currentTarget.scrollLeft,
      y: event.currentTarget.scrollTop,
    }
    if (frame !== undefined) return
    frame = requestAnimationFrame(() => {
      frame = undefined
      const next = pending
      pending = undefined
      if (!next) return
      layout.scroll.set(props.session, "context", next)
    })
  }

  // Restores the stored scroll a frame after the messages change; on mount the viewport ref restores it.
  const firstMessages = useRef(true)
  useEffect(() => {
    if (firstMessages.current) {
      firstMessages.current = false
      return
    }
    const frame = requestAnimationFrame(restoreScroll)
    return () => cancelAnimationFrame(frame)
  }, [messages])
  useEffect(() => {
    return () => {
      if (frame === undefined) return
      cancelAnimationFrame(frame)
    }
  }, [])
  return (
    <div
      className="@container h-full overflow-y-auto"
      data-scrollable
      ref={(element) => {
        setScroll(element)
        // The ref runs before the content renders into the element.
        if (element) requestAnimationFrame(restoreScroll)
      }}
      onScroll={handleScroll}
    >
      <div data-slot="session-usage-content" className="flex flex-col gap-7 px-4 pt-4 pb-6 md:px-6 md:pb-10">
        {/* Context window */}
        <section className="flex flex-col gap-2.5">
          <div className="flex items-baseline gap-2">
            <div className={sectionLabel}>{ctx.t("window.title")}</div>
            <div
              className="ms-auto rounded-md px-2 text-[15px] font-[590] tabular-nums tracking-[-0.02em]"
              style={{
                background: levelPaint.surface,
                color: levelPaint.tone,
              }}
            >
              {formatter.percent(context?.pct)}
            </div>
          </div>

          <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" aria-hidden="true">
            <div
              className="h-full"
              style={{
                width: `${barSegments?.system ?? 0}%`,
                background: "var(--v2-blue-600)",
              }}
            />
            <div
              className="h-full"
              style={{
                width: `${barSegments?.history ?? 0}%`,
                background: "color-mix(in oklab, var(--v2-green-600) 55%, var(--v2-cyan-700))",
              }}
            />
            <div
              className="h-full"
              style={{
                width: `${barSegments?.toolResults ?? 0}%`,
                background: "var(--v2-orange-500)",
              }}
            />
            <div
              className="h-full"
              style={{
                width: `${barSegments?.output ?? 0}%`,
                background: "var(--v2-purple-500)",
              }}
            />
            <div
              className="h-full"
              style={{
                width: `${barSegments?.safety ?? 0}%`,
                background: "var(--v2-grey-700)",
              }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-v2-text-text-faint">
            <span className="inline-flex items-center gap-1.5">
              <i
                className="size-[7px] rounded-[2px]"
                style={{
                  background: "var(--v2-blue-600)",
                }}
              />
              {ctx.t("window.compositionSystem")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i
                className="size-[7px] rounded-[2px]"
                style={{
                  background: "color-mix(in oklab, var(--v2-green-600) 55%, var(--v2-cyan-700))",
                }}
              />
              {ctx.t("window.compositionHistory")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i
                className="size-[7px] rounded-[2px]"
                style={{
                  background: "var(--v2-orange-500)",
                }}
              />
              {ctx.t("window.compositionTools")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i
                className="size-[7px] rounded-[2px]"
                style={{
                  background: "var(--v2-purple-500)",
                }}
              />
              {ctx.t("window.legendOutputReserve")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i
                className="size-[7px] rounded-[2px]"
                style={{
                  background: "var(--v2-grey-700)",
                }}
              />
              {ctx.t("window.legendSafetyReserve")}
            </span>
            <span className="ms-auto text-v2-text-text-muted">
              {ctx.t("window.remaining", {
                limit: formatter.compact(context?.limit),
                turns: remainingTurns ?? "—",
              })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-v2-text-text-faint">
            <span>
              {ctx.t("window.legendOutput")}{" "}
              <span className="tabular-nums text-v2-text-text-muted">{formatter.compact(spentTokens.output)}</span>
            </span>
            <span>
              {ctx.t("window.legendReasoning")}{" "}
              <span className="tabular-nums text-v2-text-text-muted">{formatter.compact(spentTokens.reasoning)}</span>
            </span>
            <span className="ms-auto">
              {ctx.t("window.perTurn", {
                tokens: perTurnText,
              })}
            </span>
          </div>

          <CompactionChart
            session={props.session}
            points={scope?.points ?? []}
            compactions={scope?.compactions ?? []}
            turns={scope?.turnsSinceCompaction ?? 0}
          />

          <div className="grid grid-cols-2 overflow-hidden rounded-[10px] border border-v2-border-border-muted bg-v2-border-border-muted gap-px">
            <Tile
              label={ctx.t("stats.cost")}
              value={costText}
              sub={
                <span className="inline-flex items-center gap-1">
                  {costSource}
                  {spend?.estimated && <PriceDetails breakdown={breakdown} cost={costText} />}
                </span>
              }
            />
            <Tile
              label={ctx.t("stats.messages")}
              value={counts.loaded.toLocaleString(i18n.locale())}
              sub={ctx.t("stats.messagesAll", {
                count: counts.turns,
              })}
            />
            <Tile
              label={ctx.t("stats.rate")}
              value={
                <>
                  {formatter.rate(rateStats?.avg)}
                  <span className="ms-1 text-[11px] font-[400] text-v2-text-text-faint">tok/s</span>
                </>
              }
              sub={ctx.t("stats.rateSub", {
                last: formatter.rate(rateStats?.last),
                low: formatter.rate(rateStats?.low),
              })}
            />
            <Tile
              label={ctx.t("stats.duration")}
              value={formatter.duration(sessionDuration)}
              sub={ctx.t("stats.lastActivity", {
                time: formatter.clock(info?.time.updated),
              })}
            />
          </div>
        </section>

        {/* Model */}
        <section className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2">
            <div className={sectionLabel}>{ctx.t("model.title")}</div>
            <div className="ms-auto flex items-center gap-2">
              <span className="rounded-[5px] bg-v2-background-bg-layer-02 px-1.5 text-[11.5px] text-v2-text-text-muted">
                {ctx.t(spend?.estimated ? "model.priceLocal" : "model.priceServer")}
              </span>
              <button
                type="button"
                className="text-[12px] text-v2-text-text-accent hover:underline"
                onClick={() => ctx.layout.settings()}
              >
                {ctx.t("model.configure")}
              </button>
            </div>
          </div>
          <div className={`${card} flex items-center gap-2.5 px-3 py-2.5`}>
            <Icon name="status" size="small" className="shrink-0 text-v2-text-text-muted" />
            <span className="text-[12.5px] font-[530] text-v2-text-text-base">{context?.modelLabel ?? "—"}</span>
            <span className="text-v2-border-border-strong">·</span>
            <span className="text-[12px] text-v2-text-text-faint">
              {ctx.t("model.contextLimit", {
                limit: formatter.compact(context?.limit),
              })}
            </span>
            <span className="text-v2-border-border-strong">·</span>
            <span className="text-[12px] text-v2-text-text-faint">{context?.providerLabel ?? "—"}</span>
          </div>
        </section>

        {/* Layer assembly: frozen L1-L3 snapshot, live layers, and the version genealogy */}
        <ContextAssembly session={props.session} />

        {/* Calls */}
        <section className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2">
            <div className={sectionLabel}>{ctx.t("calls.title")}</div>
            <div className="ms-auto flex items-center gap-2 text-[11.5px] text-v2-text-text-faint">
              <span>
                {ctx.t("calls.summary", {
                  count: summary.total,
                  rate: summary.success,
                })}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className={clsx("rounded-full border px-2 py-px text-[11.5px]", {
                "border-transparent bg-v2-background-bg-accent text-v2-text-text-contrast": filter === "all",
                "border-v2-border-border-muted text-v2-text-text-muted": filter !== "all",
              })}
              onClick={() => revealCalls("all")}
            >
              {ctx.t("calls.filterAll")}
              <span className="ms-1 opacity-60">{summary.total}</span>
            </button>
            <button
              type="button"
              className={clsx("rounded-full border px-2 py-px text-[11.5px]", {
                "border-transparent bg-v2-background-bg-accent text-v2-text-text-contrast": filter === "failed",
                "border-v2-border-border-muted text-v2-text-text-muted": filter !== "failed",
              })}
              onClick={() => revealCalls("failed")}
            >
              {ctx.t("calls.filterFailed")}
              <span className="ms-1 opacity-60">{summary.failed}</span>
            </button>
            <button
              type="button"
              className={clsx("rounded-full border px-2 py-px text-[11.5px]", {
                "border-transparent bg-v2-background-bg-accent text-v2-text-text-contrast": filter === "slow",
                "border-v2-border-border-muted text-v2-text-text-muted": filter !== "slow",
              })}
              onClick={() => revealCalls("slow")}
            >
              {ctx.t("calls.filterSlow")}
              <span className="ms-1 opacity-60">{summary.slow}</span>
            </button>
          </div>

          <div
            ref={setCallTable}
            className="overflow-hidden rounded-[10px] border border-v2-border-border-muted bg-v2-background-bg-base"
          >
            <div
              className="grid h-7 items-center gap-x-1.5 bg-v2-background-bg-layer-01 px-2.5 text-[11px] text-v2-text-text-faint [&>*:nth-child(n+2)]:text-end"
              style={{
                gridTemplateColumns: callLayout.grid,
              }}
            >
              <span>{ctx.t("calls.time")}</span>
              <span>{ctx.t("calls.input")}</span>
              <span>{ctx.t("calls.cache")}</span>
              <span>{ctx.t("calls.output")}</span>
              <span>{ctx.t("calls.rate")}</span>
              {callLayout.duration && <span>{ctx.t("calls.duration")}</span>}
              <span>
                {ctx.t("calls.costIn", {
                  currency: callCurrency(),
                })}
              </span>
              {callLayout.status && <span />}
            </div>

            {shownCalls.length > 0 ? (
              shownCalls.slice(0, callsShown).map((call) => {
                const open = () => openCall === call.message.id
                return (
                  <>
                    <button
                      type="button"
                      className={clsx(
                        "grid w-full items-center gap-x-1.5 border-b border-v2-border-border-muted px-2.5 text-start text-[12px] [&>*:nth-child(n+2)]:text-end last:border-b-0 hover:bg-v2-overlay-simple-overlay-hover",
                        {
                          "h-[34px]": true,
                        },
                      )}
                      style={{
                        gridTemplateColumns: callLayout.grid,
                        boxShadow: call.failed
                          ? "inset 2px 0 0 var(--v2-state-fg-danger)"
                          : call.retried
                            ? "inset 2px 0 0 var(--v2-state-fg-warning)"
                            : undefined,
                      }}
                      onClick={() => toggleCall(call.message.id)}
                      aria-expanded={open()}
                    >
                      <span className="font-mono text-[11px] tabular-nums text-v2-text-text-faint">
                        {formatter.clock(call.started)}
                      </span>
                      <span className="tabular-nums text-v2-text-text-base">{formatter.number(call.tokens.input)}</span>
                      <span
                        className={clsx("tabular-nums", {
                          "text-v2-text-text-faint": call.tokens.cache.read === 0,
                          "text-v2-text-text-base": call.tokens.cache.read > 0,
                        })}
                      >
                        {formatter.number(call.tokens.cache.read)}
                      </span>
                      <span className="tabular-nums text-v2-text-text-base">
                        {formatter.number(call.tokens.output)}
                      </span>
                      <span className="flex items-center justify-end gap-1.5">
                        <i className="h-[3px] w-[30px] shrink-0 overflow-hidden rounded-full bg-v2-background-bg-layer-02">
                          <i
                            className="block h-full rounded-full"
                            style={{
                              width: `${Math.min(100, ((call.rate ?? 0) / Math.max(rateStats?.avg ?? 200, 1)) * 60)}%`,
                              background:
                                (call.duration ?? 0) >= 10_000
                                  ? "var(--v2-state-fg-warning)"
                                  : "var(--v2-text-text-muted)",
                            }}
                          />
                        </i>
                        <span
                          className={clsx("tabular-nums", {
                            "text-v2-state-fg-warning": (call.duration ?? 0) >= 10_000,
                            "text-v2-text-text-base": (call.duration ?? 0) < 10_000,
                          })}
                        >
                          {formatter.rate(call.rate)}
                        </span>
                      </span>
                      {callLayout.duration && (
                        <span
                          className={clsx("tabular-nums", {
                            "text-v2-state-fg-warning": (call.duration ?? 0) >= 10_000,
                            "text-v2-text-text-muted": (call.duration ?? 0) < 10_000,
                          })}
                        >
                          {formatter.duration(call.duration)}
                        </span>
                      )}
                      {callLayout.cost && (
                        <span className="tabular-nums text-v2-text-text-muted">{callCost(call)}</span>
                      )}
                      {callLayout.status && (
                        <span className="flex justify-end">
                          {call.failed ? (
                            <span className="rounded bg-v2-state-bg-danger px-1 text-[10.5px] text-v2-state-fg-danger">
                              {ctx.t("calls.failed")}
                            </span>
                          ) : call.retried ? (
                            <span className="whitespace-nowrap rounded bg-v2-state-bg-warning px-1 text-[10.5px] text-v2-state-fg-warning">
                              {ctx.t("calls.retry", {
                                count: call.message.retry?.attempt ?? 1,
                              })}
                            </span>
                          ) : call.truncated ? (
                            <span className="rounded bg-v2-state-bg-warning px-1 text-[10.5px] text-v2-state-fg-warning">
                              {ctx.t("calls.truncated")}
                            </span>
                          ) : (
                            <i className="size-1.5 rounded-full bg-v2-state-fg-success" />
                          )}
                        </span>
                      )}
                    </button>

                    {open() && (
                      <div className="flex flex-col gap-2.5 border-b border-v2-border-border-muted bg-v2-background-bg-layer-01 px-3 py-2.5 text-[11.5px] text-v2-text-text-muted">
                        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                          <Field label={ctx.t("calls.ttft")} value={formatter.duration(call.ttft)} />
                          <Field label={ctx.t("calls.reasoning")} value={formatter.number(call.tokens.reasoning)} />
                          <Field label={ctx.t("calls.cacheWrite")} value={formatter.number(call.tokens.cache.write)} />
                          <Field
                            label={ctx.t("calls.tools")}
                            value={call.message.content.filter((item) => item.type === "tool").length}
                          />
                          {!callLayout.duration && (
                            <Field label={ctx.t("calls.duration")} value={formatter.duration(call.duration)} />
                          )}
                          {!callLayout.cost && (
                            <Field
                              label={ctx.t("calls.costIn", {
                                currency: callCurrency(),
                              })}
                              value={callCost(call)}
                            />
                          )}
                        </div>
                        {call.message.error && (
                          <div className="flex items-start gap-2 rounded-md bg-v2-state-bg-danger px-2.5 py-2 text-v2-state-fg-danger">
                            <Icon name="circle-exclamation" size="small" className="mt-px shrink-0" />
                            <span>
                              {call.message.error.message}
                              {call.message.error.status && (
                                <span className="opacity-70"> ({call.message.error.status})</span>
                              )}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            className="text-[12px] text-v2-text-text-accent hover:underline"
                            onClick={() => {
                              if (!call.anchor) return
                              document.querySelector(`[data-message-id="${call.anchor}"]`)?.scrollIntoView({
                                block: "center",
                                behavior: "smooth",
                              })
                            }}
                            disabled={!call.anchor}
                          >
                            {ctx.t("calls.locate")}
                          </button>
                          <span className="text-[10.5px] text-v2-text-text-faint">{ctx.t("calls.rateHint")}</span>
                        </div>
                      </div>
                    )}
                  </>
                )
              })
            ) : (
              <div className="flex items-center justify-center py-8 text-[12px] text-v2-text-text-faint">
                {ctx.t("calls.empty")}
              </div>
            )}

            {shownCalls.length > callsShown && (
              <button
                type="button"
                className="flex w-full items-center justify-center gap-1.5 border-t border-v2-border-border-muted px-2.5 py-2 text-[12px] text-v2-text-text-accent hover:bg-v2-overlay-simple-overlay-hover"
                onClick={() => setCallsShown(callsShown + callsPage)}
              >
                {ctx.t("common.loadMore")}
                <span className="text-v2-text-text-faint">{shownCalls.length - callsShown}</span>
              </button>
            )}
          </div>

          {rateStats && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <div className="text-[11.5px] font-[530] text-v2-text-text-muted">{ctx.t("calls.trend")}</div>
                <div className="ms-auto text-[11px] text-v2-text-text-faint">
                  {ctx.t("calls.baseline", {
                    rate: formatter.rate(rateStats.avg),
                  })}
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <Sparkline rates={rateStats.rates.slice(-8)} baseline={rateStats.avg} />
                <span className="text-[11px] text-v2-text-text-faint">
                  {ctx.t("stats.rateSub", {
                    last: formatter.rate(rateStats.last),
                    low: formatter.rate(rateStats.low),
                  })}
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Session context */}
        <section className="flex flex-col gap-2.5">
          <div className={sectionLabel}>{ctx.t("session.title")}</div>
          <div className={`${card} overflow-hidden`}>
            <div className="flex items-center gap-2.5 border-b border-v2-border-border-muted px-3 py-2 text-[12px]">
              <span className="w-[72px] shrink-0 text-v2-text-text-faint">{ctx.t("session.project")}</span>
              <span className="truncate text-v2-text-text-base">
                {props.session.listedProject?.name ?? props.session.project?.name ?? "—"}
              </span>
            </div>
            <div className="flex items-center gap-2.5 border-b border-v2-border-border-muted px-3 py-2 text-[12px]">
              <span className="w-[72px] shrink-0 text-v2-text-text-faint">{ctx.t("session.directory")}</span>
              <span className="truncate font-mono text-[11.5px] text-v2-text-text-base">{props.session.directory}</span>
            </div>
            <div className="flex items-center gap-2.5 px-3 py-2 text-[12px]">
              <span className="w-[72px] shrink-0 text-v2-text-text-faint">{ctx.t("session.parent")}</span>
              {parent ? (
                <button
                  type="button"
                  className="truncate text-start text-v2-text-text-base hover:underline"
                  onClick={() => openSession(parent.id)}
                >
                  {parent.title}
                </button>
              ) : (
                <span className="text-v2-text-text-faint">{ctx.t("session.root")}</span>
              )}
            </div>
          </div>

          {children.length > 0 && (
            <>
              <div className="flex items-center gap-2">
                <div className="text-[11.5px] font-[530] text-v2-text-text-muted">{ctx.t("session.children")}</div>
                <div className="ms-auto text-[11px] text-v2-text-text-faint">
                  {ctx.t("session.childrenMeta", {
                    count: children.length,
                    cost: childrenSpend,
                  })}
                </div>
              </div>
              <div className="flex flex-col gap-px overflow-hidden rounded-[10px] border border-v2-border-border-muted bg-v2-border-border-muted">
                {children.map((child) => (
                  <button
                    type="button"
                    className="flex items-center gap-2 bg-v2-background-bg-base px-3 py-2 text-start text-[12px] hover:bg-v2-overlay-simple-overlay-hover"
                    onClick={() => openSession(child.id)}
                  >
                    <span className="truncate text-v2-text-text-base">{child.title}</span>
                    <span
                      className={clsx("shrink-0 rounded px-1 text-[10.5px]", {
                        "text-v2-text-text-muted": !child.running,
                        "text-v2-text-text-accent": child.running,
                      })}
                      style={{
                        background: child.running
                          ? "color-mix(in srgb, var(--v2-background-bg-accent) 15%, transparent)"
                          : "var(--v2-background-bg-layer-02)",
                      }}
                    >
                      {ctx.t(child.running ? "session.running" : "session.done")}
                    </span>
                    <span className="ms-auto shrink-0 tabular-nums text-[11.5px] text-v2-text-text-faint">
                      {usd(child.cost)}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Diagnostics */}
        <details className={`${card} overflow-hidden`} onToggle={(event) => setRawOpen(event.currentTarget.open)}>
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-[12px] text-v2-text-text-muted">
            <Icon name="chevron-right" size="small" className="shrink-0 text-v2-text-text-faint" />
            <span>{ctx.t("diag.title")}</span>
            <span className="text-[11.5px] text-v2-text-text-faint">{ctx.t("diag.subtitle")}</span>
            <span className="ms-auto shrink-0 rounded bg-v2-state-bg-warning px-1.5 text-[10.5px] text-v2-state-fg-warning">
              {ctx.t("diag.permission")}
            </span>
          </summary>
          <div className="flex flex-col gap-2 border-t border-v2-border-border-muted px-3 pb-3">
            <div className="flex items-center gap-2 pt-2.5 text-[12px] text-v2-text-text-muted">
              <span>{ctx.t("diag.systemPrompt")}</span>
              <span className="text-[11.5px] text-v2-text-text-faint">
                {ctx.t("diag.chars", {
                  count: formatter.number(systemPrompt?.length ?? 0),
                })}
              </span>
              <span className="rounded bg-v2-state-bg-warning px-1 text-[10.5px] text-v2-state-fg-warning">
                {ctx.t("diag.sensitive")}
              </span>
            </div>
            {systemPrompt && (
              <div className="max-h-[240px] overflow-y-auto rounded-md border border-v2-border-border-muted bg-v2-background-bg-base px-2.5 py-2">
                <Markdown text={systemPrompt} className="text-[11.5px]" />
              </div>
            )}

            <div className="flex items-center gap-2 pt-1 text-[12px] text-v2-text-text-muted">
              <span>{ctx.t("diag.rawMessages")}</span>
              <span className="text-[11.5px] text-v2-text-text-faint">
                {ctx.t("diag.loaded", {
                  loaded: counts.loaded,
                })}
              </span>
            </div>
            {rawOpen && (
              <Accordion
                multiple
                className="max-h-[320px] overflow-y-auto rounded-md border border-v2-border-border-muted"
              >
                {messages.slice(0, rawShown).map((message) => (
                  <RawMessage message={message} onRendered={restoreScroll} time={formatter.time} />
                ))}
                {messages.length > rawShown && (
                  <button
                    type="button"
                    className="flex w-full items-center justify-center gap-1.5 border-t border-v2-border-border-muted px-2.5 py-2 text-[12px] text-v2-text-text-accent hover:bg-v2-overlay-simple-overlay-hover"
                    onClick={() => setRawShown(rawShown + rawPage)}
                  >
                    {ctx.t("common.loadMore")}
                    <span className="text-v2-text-text-faint">{messages.length - rawShown}</span>
                  </button>
                )}
              </Accordion>
            )}

            <div className="flex items-center gap-2 pt-1 text-[12px] text-v2-text-text-muted">
              <span>{ctx.t("diag.export")}</span>
              <span className="text-[11.5px] text-v2-text-text-faint">{ctx.t("diag.redacted")}</span>
              <Button
                size="small"
                variant="ghost"
                className="ms-auto gap-1.5 px-2 text-text-weak hover:text-text-base"
                onClick={exportSession}
              >
                <Icon name="download" size="small" />
                <span>{ctx.t("export.session")}</span>
              </Button>
            </div>
          </div>
        </details>
      </div>
    </div>
  )
}
