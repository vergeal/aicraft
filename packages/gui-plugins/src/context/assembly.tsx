/** @jsxImportSource react */
import { clsx } from "clsx"
import { JSX, useMemo, useState } from "react"
import { useResizeObserver } from "@aicraft/ui/react"
import { useQuery } from "@tanstack/react-query"
import { usePlugin, type MountedSession } from "@aicraft/aix/gui"
import { useI18n } from "@aicraft/ui/context/i18n"
import { Icon } from "@aicraft/ui/icon"
import { SegmentedControl, SegmentedControlItem } from "@aicraft/ui/segmented-control"
import { Treemap } from "./treemap.js"
import { RowKey } from "./row-key.js"
/**
 * What the assembly endpoint reports. Kept structural instead of importing the generated client types:
 * the panel only reads these fields, and the endpoint is experimental (it may change shape).
 */
type Inspection = {
  readonly snapshot: {
    readonly epoch: number
    readonly prefixVersion: number
    readonly parentVersion: number | null
    readonly bumpReason: string
    readonly baselineEpoch: number
    readonly agentID: string
    readonly modelID: string
    readonly pendingAdvance: boolean
    readonly layers: ReadonlyArray<{
      readonly layer: string
      readonly kind: string
      readonly source: string
      readonly bytes: number
      readonly text: string
    }>
    readonly baseline: ReadonlyArray<{
      readonly layer: string
      readonly kind: string
      readonly source: string
      readonly bytes: number
      readonly text: string
    }>
    readonly tools: ReadonlyArray<{
      readonly name: string
      readonly bytes: number
      readonly source: string
    }>
  } | null
  readonly lineage: ReadonlyArray<{
    readonly epoch: number
    readonly prefixVersion: number
    readonly parentVersion: number | null
    readonly bumpReason: string
    readonly created: number
  }>
  readonly history: ReadonlyArray<{
    readonly id: string
    readonly label: string
    readonly started: number
    readonly messages: ReadonlyArray<{
      readonly id: string
      readonly type: string
      readonly text: string
    }>
  }>
  readonly notice: ReadonlyArray<{
    readonly key: string
    readonly layer: string
    readonly text: string
    readonly bytes: number
  }>
  readonly dynamic: ReadonlyArray<{
    readonly layer: string
    readonly source: string
    readonly bytes: number
    readonly text: string
    /** The records behind this source, each named by its own id (a retrieved memory's `mem_*`). */
    readonly items?: ReadonlyArray<{
      readonly name: string
      readonly bytes: number
      readonly text: string
    }>
  }>
}

/**
 * One row the panel lists inside a layer: what it is, where it came from, and the text it contributes.
 *
 * `name` is the message key for what this row is, and `type` is the machine identity behind it — an
 * instruction source key, a tool name, a part kind. Keeping them apart is what lets the panel read in
 * any locale without losing the identifier an operator needs to match a log or an error: a tool is
 * still `read`, a source is still `core/date`, and only the label changes.
 */
type Row = {
  /**
   * What the row is called. Either a message key resolved through `ctx.t`, or — for a row whose own
   * content is its best label, such as the prompt that opened a turn — the text itself, marked by
   * `label`. A key that resolves to itself reads as the key, so the two cases cannot share one field
   * without saying which is which.
   */
  readonly name: string
  readonly label?: "literal"
  /** Machine identity: the stable name a log, error or provider response would show. */
  readonly type: string
  /**
   * Which of this layer's lists the row came from. One layer can name the same source twice — a pending
   * notice and the request's own account of the same block — so identity is the source *and* the list,
   * never the source alone.
   */
  readonly origin?: "notice" | "sent" | "baseline" | "tools" | "part" | "turn"
  readonly bytes: number
  /** The model-visible text. Empty when the layer reports only a size. */
  readonly text: string
  /**
   * The records this row's bytes are made of, such as the memories one retrieval picked. Each carries
   * its own id so a reader can name the exact row instead of only seeing that a block was injected.
   */
  readonly items?: ReadonlyArray<{
    readonly name: string
    readonly bytes: number
    readonly text: string
  }>
}

/** How often a layer's bytes move: frozen inside an epoch, low-frequency, or per request. */
type Churn = "frozen" | "low" | "hot"
const LAYERS = ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8"] as const
const sectionLabel = "text-[12px] font-[530] text-v2-text-text-muted"
const card = "rounded-[10px] border border-v2-border-border-muted bg-v2-background-bg-layer-01"

/**
 * One hue family per churn, so colour carries the operational meaning rather than decorating: the frozen
 * prefix is blue-to-cyan (touching it invalidates the provider cache), the low band is amber, the hot tail
 * is violet-to-rose. Within a family, lightness separates the layers so eight of them stay tellable apart.
 */
const LAYER_COLORS: Record<string, string> = {
  L1: "var(--v2-blue-700)",
  L2: "var(--v2-blue-600)",
  L3: "var(--v2-cyan-700)",
  L4: "var(--v2-yellow-800)",
  L5: "color-mix(in oklab, var(--v2-yellow-800) 55%, var(--v2-yellow-300))",
  L6: "var(--v2-purple-500)",
  L7: "color-mix(in oklab, var(--v2-purple-500) 62%, var(--v2-red-300))",
  L8: "var(--v2-red-800)",
}
const layerColor = (layer: string) => LAYER_COLORS[layer] ?? "var(--v2-grey-500)"

/** The legend's sample for a churn: the family's representative, not any one layer in it. */
const churnSample = (churn: Churn) =>
  churn === "frozen" ? "var(--v2-blue-600)" : churn === "low" ? "var(--v2-yellow-800)" : "var(--v2-purple-500)"

/** The treemap's height. Tall enough for the largest tile to hold a label, short enough to stay a glance. */
const MAP_HEIGHT = 132

/** The smallest block that can still show `L4` and take a pointer: 44px wide by 22px tall. */
const MIN_TILE_AREA = 44 * 22
const encoder = new TextEncoder()
const size = (text: string) => encoder.encode(text).length

/**
 * A row's visible label. `name` is a message key, so an untranslated source resolves to the key
 * itself — which read as `assembly.source.memory` and told the reader nothing. Fall back to the
 * machine identity instead: `memory` is at least the identifier the request audit reports, and it
 * sits beside the source column the operator is matching against.
 */
const label = (row: Row, t: (key: string) => string) => {
  if (row.label === "literal") return row.name
  const translated = t(row.name)
  return translated === row.name ? row.type : translated
}

/** Bytes as a short size, since every row here is prompt text. */
function bytes(value: number): string {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(2)} MB`
}

/** Mirrors the server's readable text for one durable message: the bytes the model reads. */
function liveText(message: { type: string; [key: string]: unknown }): string {
  if (message.type === "user" || message.type === "synthetic" || message.type === "skill" || message.type === "system")
    return String(
      (
        message as {
          text?: string
        }
      ).text ?? "",
    )
  if (message.type === "shell") {
    const shell = message as {
      command?: string
      output?: {
        output?: string
      }
    }
    return `The user ran the following shell command:\n\nCommand:\n${shell.command ?? ""}\n\nOutput:\n${shell.output?.output ?? ""}`
  }
  if (message.type === "compaction") {
    const compaction = message as {
      status?: string
      summary?: string
    }
    return compaction.status === "completed" ? String(compaction.summary ?? "") : ""
  }
  if (message.type === "assistant") {
    const content =
      (
        message as {
          content?: ReadonlyArray<Record<string, unknown>>
        }
      ).content ?? []
    return content
      .map((part) => {
        if (part.type === "tool") return toolText(part)
        if (part.type === "reasoning") return ""
        return String(part.text ?? "")
      })
      .filter((text) => text !== "")
      .join("\n\n")
  }
  return ""
}

/** One tool part as the model sees it: the call with its input, then the real result or error. */
function toolText(part: Record<string, unknown>): string {
  const state = (part.state ?? {}) as {
    status?: string
    input?: unknown
    content?: unknown
    error?: {
      message?: string
    }
  }
  const call = `Tool call: ${String(part.name ?? "?")}\n${JSON.stringify(state.input ?? {}, null, 2)}`
  if (part.executed !== true) return call
  if (state.status === "completed") {
    const items = Array.isArray(state.content) ? (state.content as Array<Record<string, unknown>>) : []
    const content = items
      .map((item) => (item.type === "text" ? String(item.text ?? "") : `[${String(item.type)}]`))
      .join("\n")
    return `${call}\n\nTool result:\n${content}`
  }
  if (state.status === "error") return `${call}\n\nTool error:\n${state.error?.message ?? ""}`
  return call
}
export default function ContextAssembly(props: { session: MountedSession }) {
  const ctx = usePlugin()
  const i18n = useI18n()
  const [expandedRows, setExpandedRows] = useState(new Set<string>())
  // Every layer starts collapsed: L1 alone is 9 rows and 26 KB of text, which pushed the layers below it
  // out of view before a reader had decided what to look at.
  const [expandedLayers, setExpandedLayers] = useState(new Set<string>())
  // L3 can hold hundreds of turns; each layer shows a page at a time.
  const PAGE = 10
  const [pageSizes, setPageSizes] = useState(new Map<string, number>())

  // A completed compaction rebakes the baseline: the epoch advances and L1-L3 change wholesale. Keying
  // the read on that row makes the panel follow it instead of showing the pre-compaction snapshot until
  // the reader presses refresh. A manual advance also rebakes, but it writes only lineage and no
  // message, so there is nothing here to key on; that case still needs the refresh button.
  // 这是个查询键标记，必须在每次完成压缩时变化才会触发重读；冻结首渲染会让面板永远停在压缩前的快照。
  const rebaked = (() => {
    const id = props.session.id
    if (!id) return undefined
    const last = props.session.server.data.session.message.list(id).findLast((message) => message.type === "compaction")

    // The status is part of the marker, not just the id: a compaction keeps its row from queued to
    // completed, so the id alone would not fire when the baseline is actually rebaked.
    return last === undefined ? undefined : `${last.id}:${last.status}`
  })()

  // The panel is read-only, so a failed or missing read leaves the section empty instead of failing the tab.
  const sessionID = props.session.id
  const inspection = useQuery({
    queryKey: ["assembly", sessionID, rebaked],
    enabled: !!sessionID,
    queryFn: async (): Promise<Inspection | undefined> => {
      if (!sessionID) return undefined
      try {
        return (await props.session.server.client.experimental.session.assembly({
          sessionID,
        })) as Inspection
      } catch {
        return undefined
      }
    },
  })
  const refetch = () => void inspection.refetch()
  const toggleRow = (key: string) =>
    setExpandedRows((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const toggleLayer = (layer: string) =>
    setExpandedLayers((current) => {
      const next = new Set(current)
      if (next.has(layer)) next.delete(layer)
      else next.add(layer)
      return next
    })

  // Turns come from the message store rather than the one-shot endpoint, so L3 entries appear as
  // messages arrive. Rows that produce no request content (idle, agent-switched, a background shell's
  // duplicate) are left out: the panel lists what the model reads.
  //
  // The store only holds the newest page (20 rows, or 40 under a wider preset), while a replay window
  // after a compaction is routinely larger. Reading the window from the endpoint's `history` keeps a
  // long session's L3 complete; the store is only a live tail layered on top of it.
  // 消息与端点结果都在渲染后到达；冻结首渲染会让 L3 永远空着。但它要按消息页与端点结果重算，
  // 所以用真实依赖 memo，而不是每次渲染都重建一份被下游当作新值的新数组。
  const liveTurns = useMemo(() => {
    const id = props.session.id
    if (!id) return []
    const all = props.session.server.data.session.message.list(id)
    // L3 is the replay window, not the archive: the next request starts at the newest compaction, so
    // everything before it is exactly the history that compaction replaced. Keeping it here made a
    // compaction look like it freed nothing.
    const start = all.findLastIndex((message) => message.type === "compaction" && message.status === "completed")
    const store = start === -1 ? all : all.slice(start + 1)
    // The endpoint groups the whole window server-side and reports the text the model reads; take it
    // when it reaches further back than the page the store loaded, and let store rows that arrived
    // after that read carry the live tail.
    const history = inspection.data?.history ?? []
    const fromHistory = history.flatMap((turn) =>
      turn.messages.map((message) => ({
        id: message.id,
        type: message.type,
        text: message.text,
      })),
    )
    const known = new Set(fromHistory.map((message) => message.id))
    const messages =
      fromHistory.length > 0 && fromHistory.length > store.length
        ? [
            ...fromHistory,
            ...store
              .filter((message) => !known.has(message.id))
              .map((message) => ({
                id: message.id,
                type: message.type,
                text: liveText(message),
              })),
          ]
        : store.map((message) => ({
            id: message.id,
            type: message.type,
            text: liveText(message),
          }))
    // A live group per user message, mirroring the server's grouping so the two never disagree.
    return messages.reduce<
      Array<{
        id: string
        label: string
        messages: Array<{
          id: string
          type: string
          text: string
        }>
      }>
    >((groups, message) => {
      const entry = {
        id: message.id,
        type: message.type,
        text: message.text,
      }
      if (message.type === "user") {
        groups.push({
          id: message.id,
          label: entry.text,
          messages: [entry],
        })
        return groups
      }
      const current = groups.at(-1)
      if (!current) {
        groups.push({
          id: message.id,
          label: entry.text,
          messages: [entry],
        })
        return groups
      }
      current.messages.push(entry)
      return groups
    }, [])
    // `rebaked` 是消息变化的指纹（每次完成的压缩都会换一个值），`inspection.data` 是端点结果：
    // 二者之一变化就该重算，而不是把首渲染那一份交给下游当作新值。
  }, [props.session.id, rebaked, inspection.data])

  /**
   * The newest live turn is the one still being built, so it is L7 — this turn's input, which at the
   * turn's end folds into L3. Listing it under L3 as well would count its bytes twice and make a long
   * running turn look like settled history.
   */
  const currentTurn = useMemo(() => liveTurns.at(-1), [liveTurns])
  const settledTurns = useMemo(() => liveTurns.slice(0, -1), [liveTurns])

  /** A turn as one row. Named by the prompt that opened it: ten rows all reading "Turn" says nothing. */
  const turnRow = (group: {
    id: string
    label: string
    messages: Array<{
      type: string
      text: string
    }>
  }): Row => ({
    name: group.label.slice(0, 80) || ctx.t("assembly.turn"),
    label: "literal",
    type: group.id,
    bytes: group.messages.reduce((sum, message) => sum + size(message.text), 0),
    text: group.messages.map((message) => `[${message.type}]\n${message.text}`).join("\n\n---\n\n"),
  })

  // One entry per layer, each with the rows that actually contribute to the request.
  const layers = useMemo(() => {
    const data = inspection.data
    const snapshot = data?.snapshot
    return LAYERS.map(
      (
        layer,
      ): {
        layer: string
        churn: Churn
        rows: Row[]
      } => {
        // L1 is the whole frozen prefix: the snapshot's volatile parts plus the instruction baseline.
        // `parts` only holds the four sections with no other frozen home (agent, identity, project,
        // session), so listing it alone showed two rows while the request sent 27 KB — and made a
        // compaction, which rebakes the baseline, look like L1 had not moved at all.
        if (layer === "L1")
          return {
            layer,
            churn: "frozen" as const,
            rows: [
              ...(snapshot?.layers ?? []).map((part) => ({
                name: `assembly.kind.${part.kind}`,
                type: part.source,
                bytes: part.bytes,
                text: part.text,
              })),
              ...(snapshot?.baseline ?? [])
                .filter((entry) => entry.layer === "L1")
                .map((entry) => ({
                  name: `assembly.source.${entry.source}`,
                  type: entry.source,
                  bytes: entry.bytes,
                  text: entry.text,
                })),
              // Fixed harness text the request injects at assembly time (the memory save rules) has no
              // snapshot entry, so the audit is the only place it appears. It is L1 like the rest of the
              // frozen prefix, and leaving it out here dropped it from the panel entirely.
              ...(data?.dynamic ?? [])
                .filter((entry) => entry.layer === "L1")
                .map((entry) => ({
                  name: `assembly.source.${entry.source}`,
                  type: entry.source,
                  bytes: entry.bytes,
                  text: entry.text,
                  items: entry.items,
                })),
            ],
          }

        // The tool declaration's schema lives in the request, not in a system part, so the panel shows
        // the advertised name and its schema size instead of text it cannot show verbatim.
        if (layer === "L2")
          return {
            layer,
            churn: "frozen" as const,
            rows: [
              ...(snapshot?.tools ?? []).map((tool) => ({
                name: `assembly.tool.${tool.name}`,
                type: tool.name,
                bytes: tool.bytes,
                text: "",
              })),
              // The codemode catalog is declared L2 but is instruction text, not a tool declaration, so
              // it arrives in the baseline rather than in the tool set.
              ...(snapshot?.baseline ?? [])
                .filter((entry) => entry.layer === "L2")
                .map((entry) => ({
                  name: `assembly.source.${entry.source}`,
                  type: entry.source,
                  bytes: entry.bytes,
                  text: entry.text,
                })),
            ],
          }
        if (layer === "L3") {
          // Newest turn first, and rows that produce no request content are left out: this is the
          // transcript as the model reads it. The turns come from the live message store, so a new
          // message appears as it arrives instead of at the next manual refresh. The newest turn belongs
          // to L7 until it settles, so it is excluded here.
          return {
            layer,
            churn: "frozen" as const,
            rows: [...settledTurns].reverse().map((group) => turnRow(group)),
          }
        }

        // L4 and L5 are the low-frequency band: state claims and dynamic facts that settle rather
        // than stream. Their bytes come from the live instruction values, so a notice with content
        // shows its size instead of a placeholder zero.
        if (layer === "L4") {
          // One row per source. The request's own account of what it sent wins, because those are the bytes
          // the model actually read; a pending notice only adds a source the last request had not carried
          // yet. Listing both put `core/skill-guidance` and `core/codemode` on the layer twice, which reads
          // as four different things when it is two.
          const sent = (data?.dynamic ?? []).filter((entry) => entry.layer === "L4")
          const carried = new Set(sent.map((entry) => entry.source))
          return {
            layer,
            churn: "low" as const,
            rows: [
              ...sent.map((entry) => ({
                name: `assembly.source.${entry.source}`,
                type: entry.source,
                origin: "sent" as const,
                bytes: entry.bytes,
                text: entry.text,
              })),
              ...(data?.notice ?? [])
                .filter((notice) => !carried.has(notice.key))
                .map((notice) => ({
                  name: `assembly.source.${notice.key}`,
                  type: notice.key,
                  origin: "notice" as const,
                  bytes: notice.bytes,
                  text: notice.text,
                })),
            ],
          }
        }
        if (layer === "L5")
          return {
            layer,
            churn: "low" as const,
            rows: (data?.dynamic ?? [])
              .filter((entry) => entry.layer === "L5")
              .map((entry) => ({
                name: `assembly.source.${entry.source}`,
                type: entry.source,
                bytes: entry.bytes,
                text: entry.text,
              })),
          }
        if (layer === "L7") {
          // This turn's input as the request sees it: the prompt that opened the turn plus everything the
          // turn has produced since. It is not the user's text alone — the tool calls and results belong
          // here too, because at the turn's end the whole group folds into L3.
          const turn = currentTurn
          return {
            layer,
            churn: "hot" as const,
            rows: turn ? [turnRow(turn)] : [],
          }
        }

        // L6 and L8 are the hot band: memory injection and tail notices, recomputed per request.
        return {
          layer,
          churn: "hot" as const,
          rows: (data?.dynamic ?? [])
            .filter((entry) => entry.layer === layer)
            .map((entry) => ({
              name: `assembly.source.${entry.source}`,
              type: entry.source,
              bytes: entry.bytes,
              text: entry.text,
              items: entry.items,
            })),
        }
      },
    )
  }, [settledTurns, currentTurn])
  const totals = useMemo(() => {
    const all = layers.flatMap((entry) => entry.rows)
    return {
      frozen: layers
        .filter((entry) => entry.churn === "frozen")
        .flatMap((entry) => entry.rows)
        .reduce((sum, row) => sum + row.bytes, 0),
      total: all.reduce((sum, row) => sum + row.bytes, 0),
    }
  }, [layers])

  /**
   * Which face the layer block shows. `map` answers "what is eating the window" at a glance, which is
   * the question the panel exists for; `detail` is the row-by-row tree a reader drills into. The map is
   * the default so the answer comes before the tooling.
   */
  const [view, setView] = useState<"map" | "detail">("map")

  // The side panel is resizable, so the treemap follows its real width instead of an assumed one: the
  // tiles are laid out in pixels, and a stale width would leave gaps or overflow.
  const [map, setMap] = useState<HTMLDivElement | null>(null)
  const [mapWidth, setMapWidth] = useState(0)
  useResizeObserver(
    () => [map],
    () => {
      if (map) setMapWidth(map.clientWidth)
    },
  )

  /** One band per layer, proportioned by the bytes it contributes to this request. */
  const bands = useMemo(() => {
    const all = layers
    const total = all.reduce((sum, entry) => sum + entry.rows.reduce((inner, row) => inner + row.bytes, 0), 0)
    return all.map((entry) => {
      const bytes = entry.rows.reduce((sum, row) => sum + row.bytes, 0)
      return {
        layer: entry.layer,
        bytes,
        churn: entry.churn,
        share: total === 0 ? 0 : (bytes / total) * 100,
        rows: entry.rows.length,
      }
    })
  }, [layers])

  /**
   * The treemap's tiles, laid out in the panel's current width. A layer with no bytes gets no tile: it
   * would be a zero-area rectangle, which is either invisible or a lie, so those layers are listed below
   * the map instead.
   */
  const tiles = useMemo(() => {
    const width = mapWidth
    if (width <= 0) return []
    return Treemap.layout(
      bands.map((band) => ({
        key: band.layer,
        value: band.bytes,
      })),
      width,
      MAP_HEIGHT,
      // An 11px-tall tile is not readable and not a target. 44×22 is the smallest block that fits the
      // two-letter layer label, so that is the floor.
      MIN_TILE_AREA,
    ).map((tile) => ({
      layer: tile.key,
      x: tile.x,
      y: tile.y,
      width: tile.width,
      height: tile.height,
      bytes: tile.value,
    }))
  }, [mapWidth, bands])

  const rowKey = (layer: string, index: number, row: Row) =>
    RowKey.make({
      layer,
      origin: row.origin,
      index,
      source: row.type,
    })
  const pageSize = (layer: string) => pageSizes.get(layer) ?? PAGE
  const visibleRows = (layer: string, rows: readonly Row[]) => rows.slice(0, pageSize(layer))
  const growPage = (layer: string) => setPageSizes((current) => new Map(current).set(layer, pageSize(layer) + PAGE))

  /** A collapsible row: the header always, its text when opened. */
  const RowView = (rowProps: { layer: string; row: Row; index: number }): JSX.Element => {
    const key = rowKey(rowProps.layer, rowProps.index, rowProps.row)
    const open = () => expandedRows.has(key)
    const expandable = () => rowProps.row.text.length > 0
    return (
      <div
        className={clsx("flex flex-col", {
          "border-t border-v2-border-border-muted": rowProps.index > 0,
        })}
      >
        <button
          type="button"
          className="flex items-center gap-2 px-3 py-1.5 text-start hover:bg-v2-overlay-simple-overlay-hover disabled:cursor-default"
          onClick={() => expandable() && toggleRow(key)}
          disabled={!expandable()}
          aria-expanded={expandable() ? open() : undefined}
        >
          {expandable() ? (
            <Icon
              name="chevron-right"
              size="small"
              className="shrink-0 text-v2-text-text-faint"
              style={{
                transform: open() ? "rotate(90deg)" : undefined,
              }}
            />
          ) : (
            <span className="w-3" />
          )}
          <span className="min-w-0 truncate text-[11.5px] text-v2-text-text-base">{label(rowProps.row, ctx.t)}</span>
          <span className="shrink-0 text-[10.5px] text-v2-text-text-faint">{rowProps.row.type}</span>
          <span className="ms-auto shrink-0 text-[11px] tabular-nums text-v2-text-text-faint">
            {bytes(rowProps.row.bytes)}
          </span>
        </button>
        {open() && (
          <div className="border-t border-v2-border-border-muted bg-v2-background-bg-base">
            {/* The records behind the row, named by their own id: a retrieved memory lists as its
                `mem_*` so the reader can match it against the memory tool's output and the store. */}
            {rowProps.row.items?.length ? (
              <div className="flex flex-col divide-y divide-v2-border-border-muted">
                {rowProps.row.items.map((item) => (
                  <div className="flex flex-col gap-0.5 px-3 py-1.5">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 truncate font-mono text-[11px] text-v2-text-text-base">{item.name}</span>
                      <span className="ms-auto shrink-0 text-[11px] tabular-nums text-v2-text-text-faint">
                        {bytes(item.bytes)}
                      </span>
                    </div>
                    <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-words text-[11px] leading-[1.5] text-v2-text-text-muted select-text">
                      {item.text}
                    </pre>
                  </div>
                ))}
              </div>
            ) : null}
            <pre className="max-h-[280px] overflow-auto whitespace-pre-wrap break-words border-t border-v2-border-border-muted px-3 py-2 text-[11px] leading-[1.5] text-v2-text-text-muted select-text">
              {rowProps.row.text}
            </pre>
          </div>
        )}
      </div>
    )
  }
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <div className={sectionLabel}>{ctx.t("assembly.title")}</div>
        <SegmentedControl
          value={view}
          // SAFETY: the control's value space is exactly the two items it renders below.
          onChange={(value) => value && setView(value as "map" | "detail")}
          className="ms-auto"
        >
          <SegmentedControlItem value="map">
            <span>{ctx.t("assembly.viewMap")}</span>
          </SegmentedControlItem>
          <SegmentedControlItem value="detail">
            <span>{ctx.t("assembly.viewDetail")}</span>
          </SegmentedControlItem>
        </SegmentedControl>
        <button
          type="button"
          className="text-[11.5px] text-v2-text-text-accent hover:underline disabled:opacity-50"
          onClick={() => refetch()}
          disabled={inspection.isFetching}
        >
          {inspection.isFetching ? ctx.t("assembly.loading") : ctx.t("assembly.refresh")}
        </button>
      </div>

      {inspection.data?.snapshot ? (
        <div className={`${card} flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-[12px]`}>
          <span className="text-v2-text-text-base">
            {ctx.t("assembly.epoch")} <span className="tabular-nums">{(inspection.data?.snapshot).epoch}</span>
          </span>
          <span className="text-v2-text-text-base">
            {ctx.t("assembly.version")}{" "}
            <span className="tabular-nums">v{(inspection.data?.snapshot).prefixVersion}</span>
          </span>
          <span className="text-v2-text-text-faint">
            {ctx.t("assembly.parent", {
              version: (inspection.data?.snapshot).parentVersion ?? "—",
            })}
          </span>
          {(inspection.data?.snapshot).bumpReason !== "initial" && (
            <span className="rounded-[5px] bg-v2-background-bg-layer-02 px-1.5 text-[11px] text-v2-text-text-muted">
              {ctx.t(`assembly.reason.${(inspection.data?.snapshot).bumpReason}`)}
            </span>
          )}
          {(inspection.data?.snapshot).pendingAdvance && (
            <span className="rounded-[5px] bg-v2-state-bg-warning px-1.5 text-[11px] text-v2-state-fg-warning">
              {ctx.t("assembly.pendingAdvance")}
            </span>
          )}
          <span className="ms-auto text-v2-text-text-faint">
            {ctx.t("assembly.agentModel", {
              agent: (inspection.data?.snapshot).agentID,
              model: (inspection.data?.snapshot).modelID,
            })}
          </span>
        </div>
      ) : (
        <div className={`${card} px-3 py-2.5 text-[12px] text-v2-text-text-faint`}>{ctx.t("assembly.noSnapshot")}</div>
      )}

      {/* The map: the request as one rectangle, cut into tiles whose areas are the bytes each layer
          holds. A reader sees which layer owns the window without reading a single number; the tiles that
          matter are large, and a layer holding nothing gets no tile at all — it is listed below the map
          instead, because a zero-area block would either be invisible or lie about its share. */}
      {view === "map" && (
        <div className={`${card} flex flex-col gap-2.5 p-3`}>
          <div className="flex items-baseline gap-2">
            <span className="text-[11.5px] tabular-nums text-v2-text-text-muted">
              {ctx.t("assembly.mapTotal", {
                size: bytes(totals.total),
              })}
            </span>
            <span className="ms-auto flex items-center gap-3 text-[11px] text-v2-text-text-faint">
              {(
                [
                  {
                    churn: "frozen",
                  },
                  {
                    churn: "low",
                  },
                  {
                    churn: "hot",
                  },
                ] as const
              ).map((group) => (
                <span className="inline-flex items-center gap-1">
                  <i
                    className="size-[6px] rounded-[1px]"
                    style={{
                      background: churnSample(group.churn),
                    }}
                  />
                  {ctx.t(`assembly.churn.${group.churn}`)}
                </span>
              ))}
            </span>
          </div>

          <div
            ref={setMap}
            className="relative w-full overflow-hidden rounded-[6px] bg-v2-background-bg-layer-02"
            style={{
              height: `${MAP_HEIGHT}px`,
            }}
          >
            {tiles.map((tile) => (
              // The gap is an inset on the paint, not a subtraction from the geometry: shrinking the
              // box while keeping its origin made sub-pixel tiles push the last column past the edge,
              // which `overflow-hidden` then cut off.
              <div
                className="absolute"
                style={{
                  left: `${tile.x}px`,
                  top: `${tile.y}px`,
                  width: `${tile.width}px`,
                  height: `${tile.height}px`,
                }}
              >
                <div
                  className="flex h-full w-full flex-col justify-end overflow-hidden p-1.5"
                  style={{
                    background: layerColor(tile.layer),
                    borderRadius: "3px",
                    // Inset by half a pixel on each side so neighbouring tiles read as separate blocks.
                    boxShadow: "inset 0 0 0 0.5px var(--v2-background-bg-layer-02)",
                  }}
                  title={`${ctx.t(`assembly.layer.${tile.layer}`)} · ${bytes(tile.bytes)}`}
                >
                  {/* A label only where it fits. Text on a 6px tile would be clipped mid-glyph, so it is
                      dropped instead of truncated — the legend and the rows below carry the identity. */}
                  {tile.width > 34 && tile.height > 22 && (
                    <span className="text-[10px] font-[590] leading-none text-white/90 tabular-nums">{tile.layer}</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Everything the map cannot draw: layers with no bytes, and the count beside each tile. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-v2-text-text-faint">
            {bands
              .filter((band) => band.bytes === 0)
              .map((band) => (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <i
                    className="size-[6px] rounded-[1px] opacity-30"
                    style={{
                      background: layerColor(band.layer),
                    }}
                  />
                  {band.layer} {ctx.t(`assembly.layer.${band.layer}`)} · 0 B
                </span>
              ))}
            <span className="ms-auto tabular-nums">
              {ctx.t("assembly.mapBreakdown", {
                layers: String(bands.filter((band) => band.bytes > 0).length),
                rows: String(bands.reduce((sum, band) => sum + band.rows, 0)),
              })}
            </span>
          </div>
        </div>
      )}

      {/* Layers in assembly order. Each expands to the rows it contributes, and a row expands to its text. */}
      {view === "detail" && (
        <div className={`${card} flex flex-col overflow-hidden`}>
          {/* The lineage root: every prefix version descends from the session's first bake, so the tree
            starts here instead of implying L1 is where the assembly began. */}
          {inspection.data?.snapshot && (
            <div className="flex items-center gap-2 px-3 py-2">
              <span className="w-3 shrink-0" />
              <span className="min-w-0 truncate text-[11.5px] font-[590] text-v2-text-text-base">
                {ctx.t("assembly.origin", {
                  version: (inspection.data?.snapshot).prefixVersion,
                })}
              </span>
              <span className="shrink-0 text-[10.5px] tabular-nums text-v2-text-text-faint">
                {ctx.t("assembly.originEpoch", {
                  epoch: (inspection.data?.snapshot).epoch,
                })}
              </span>
              <span className="ms-auto shrink-0 text-[11px] text-v2-text-text-faint">
                {ctx.t(`assembly.reason.${(inspection.data?.snapshot).bumpReason}`)}
              </span>
            </div>
          )}
          {layers.map((entry, index) => {
            const open = () => expandedLayers.has(entry.layer)
            const layerBytes = () => entry.rows.reduce((sum, row) => sum + row.bytes, 0)
            return (
              <div
                className={clsx("flex flex-col", {
                  "border-t border-v2-border-border-muted": index > 0,
                })}
              >
                <button
                  type="button"
                  className="flex items-center gap-2 px-3 py-2 text-start hover:bg-v2-overlay-simple-overlay-hover"
                  onClick={() => toggleLayer(entry.layer)}
                  aria-expanded={open()}
                >
                  <Icon
                    name="chevron-right"
                    size="small"
                    className="shrink-0 text-v2-text-text-faint"
                    style={{
                      transform: open() ? "rotate(90deg)" : undefined,
                    }}
                  />
                  <span className="w-5 shrink-0 text-[11.5px] font-[590] tabular-nums text-v2-text-text-base">
                    {entry.layer}
                  </span>
                  <span className="min-w-0 truncate text-[11.5px] text-v2-text-text-muted">
                    {ctx.t(`assembly.layer.${entry.layer}`)}
                  </span>
                  <span
                    className={clsx("shrink-0 rounded-[4px] px-1 text-[10.5px]", {
                      "bg-v2-background-bg-layer-02 text-v2-text-text-muted": entry.churn === "frozen",
                      "bg-v2-background-bg-layer-03 text-v2-text-text-base": entry.churn === "low",
                      "bg-v2-state-bg-success text-v2-state-fg-success": entry.churn === "hot",
                    })}
                  >
                    {ctx.t(
                      entry.churn === "frozen"
                        ? "assembly.frozen"
                        : entry.churn === "low"
                          ? "assembly.low"
                          : "assembly.hot",
                    )}
                  </span>
                  {entry.rows.length > 0 && (
                    <span className="shrink-0 text-[10.5px] tabular-nums text-v2-text-text-faint">
                      {ctx.t("assembly.rowCount", {
                        count: entry.rows.length,
                      })}
                    </span>
                  )}
                  <span className="ms-auto shrink-0 text-[11px] tabular-nums text-v2-text-text-faint">
                    {bytes(layerBytes())}
                  </span>
                </button>
                {open() &&
                  (entry.rows.length > 0 ? (
                    <div className="bg-v2-background-bg-base">
                      {visibleRows(entry.layer, entry.rows).map((row, rowIndex) => (
                        <RowView layer={entry.layer} row={row} index={rowIndex} />
                      ))}
                      {entry.rows.length > pageSize(entry.layer) && (
                        <button
                          type="button"
                          className="flex w-full items-center justify-center gap-1.5 border-t border-v2-border-border-muted px-3 py-2 text-[11.5px] text-v2-text-text-accent hover:bg-v2-overlay-simple-overlay-hover"
                          onClick={() => growPage(entry.layer)}
                        >
                          {ctx.t("assembly.loadMore")}
                          <span className="text-v2-text-text-faint">{entry.rows.length - pageSize(entry.layer)}</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="border-t border-v2-border-border-muted bg-v2-background-bg-base px-3 py-2 text-[11px] text-v2-text-text-faint">
                      {ctx.t("assembly.emptyLayer")}
                    </div>
                  ))}
              </div>
            )
          })}
        </div>
      )}

      {/* Genealogy: every version ever built, oldest first. */}
      {(inspection.data?.lineage.length ?? 0) > 0 && (
        <div className={`${card} overflow-hidden`}>
          {inspection.data!.lineage.map((entry, index) => (
            <div
              className={clsx("flex items-center gap-2.5 px-3 py-1.5 text-[11.5px]", {
                "border-t border-v2-border-border-muted": index > 0,
              })}
            >
              <span className="w-10 shrink-0 tabular-nums text-v2-text-text-faint">
                {ctx.t("assembly.epochShort", {
                  epoch: entry.epoch,
                })}
              </span>
              <span className="shrink-0 tabular-nums text-v2-text-text-base">v{entry.prefixVersion}</span>
              <span className="min-w-0 truncate text-v2-text-text-muted">
                {entry.bumpReason !== "initial" && ctx.t(`assembly.reason.${entry.bumpReason}`)}
              </span>
              <span className="ms-auto shrink-0 text-v2-text-text-faint">
                {new Intl.DateTimeFormat(i18n.locale(), {
                  timeStyle: "medium",
                }).format(entry.created)}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-3 text-[11px] text-v2-text-text-faint">
        <span>
          {ctx.t("assembly.frozenTotal", {
            size: bytes(totals.frozen),
          })}
        </span>
        <span className="ms-auto">
          {ctx.t("assembly.total", {
            size: bytes(totals.total),
          })}
        </span>
      </div>
    </section>
  )
}
