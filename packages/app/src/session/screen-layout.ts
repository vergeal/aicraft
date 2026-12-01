/** @jsxImportSource react */
import { useEffect, useState } from "react"
import { useResizeObserver } from "@aicraft/ui/react"
import { useSizing } from "./helpers"
import type { SessionModel } from "./model"
import type { RegionEntry } from "@/runtime/plugin/panels"
import { panelKey } from "@/runtime/plugin/panel-keys"
import {
  clampSessionPanelWidth,
  SIDE_PANE_WIDTH_MIN,
  sessionPanelWidthCss,
  sessionPanelWidthMax,
  sidePanelWidthCss,
} from "./session-panel-width"

/** Side region widths of panels that size themselves, by `${plugin}:${panel id}`. */
export type PanelWidths = {
  get(panel: string): number | undefined
  set(panel: string, width: number): void
}

/**
 * wide asks for the wider session minimum. panel is the tab the side pane shows: while its panel has a width of its
 * own (stored in widths, else `Panel.width`), that width sizes the side region and a drag stores it there.
 */
export function useSessionScreenLayout(
  session: SessionModel,
  input: {
    wide: boolean
    panel: RegionEntry | undefined
    widths: PanelWidths
  },
) {
  const size = useSizing()
  const view = session.layout.view
  const [row, setRow] = useState<HTMLDivElement | undefined>(undefined)
  const [rowSize, setRowSize] = useState<{ width?: number; gap?: number }>({})
  const tabsOpen = session.isDesktop && view.side.opened() && !!session.identity.params.id
  const panel = input.panel
  // 面板宽度存在订阅中的 layout store 里，get 是响应式读取；依赖 []/输入对象会把宽度钉在首帧。
  const sized = (() => {
    if (!panel) return
    const key = panelKey(panel.plugin, panel.provider.id)
    const width =
      input.widths.get(key) ?? (panel.provider.width === "narrow" ? SIDE_PANE_WIDTH_MIN : panel.provider.width)
    if (width === undefined) return
    return {
      key,
      width,
    }
  })()

  useResizeObserver(() => [row], () => {
    if (!row) return
    // The row's real gap, not a constant. The shell folds the side panel against the conversation and clears the
    // row's gap, so assuming 8px left the panel's contents 8px narrower than the box a panel flight measured, and
    // the panel's head shifted when the flight landed.
    const box = row.getBoundingClientRect()
    const next = {
      width: box.width,
      gap: Number.parseFloat(getComputedStyle(row).columnGap) || 0,
    }
    // A fresh object re-rendered the screen on every observation even when the row had not changed, which fed the
    // panel flight's own paint back into this observer.
    setRowSize((current) => (current.width === next.width && current.gap === next.gap ? current : next))
  })

  const gap = rowSize.gap ?? 0
  const available = rowSize.width === undefined ? undefined : rowSize.width - gap
  const splitSide = tabsOpen && input.wide
  const resizedWidth =
    sized && available !== undefined
      ? clampSessionPanelWidth({
          width: available - Math.max(SIDE_PANE_WIDTH_MIN, sized.width),
          available,
          split: splitSide,
          resized: true,
        })
      : clampSessionPanelWidth({
          width: view.session.width,
          available,
          split: splitSide,
          resized: view.session.resized,
        })
  const panelWidth = !tabsOpen
    ? "100%"
    : sized
      ? sidePanelWidthCss(sized.width, gap)
      : sessionPanelWidthCss({
          width: view.session.width,
          split: splitSide,
          resized: view.session.resized,
          gap,
        })
  const panelMax =
    available === undefined
      ? 1000
      : sessionPanelWidthMax({
          available,
          split: splitSide,
          resized: true,
        })

  // The side panel's open width, kept through a close as the far end of its travel.
  const [lastSideWidth, setLastSideWidth] = useState<number | undefined>(undefined)
  const measuredSideWidth = tabsOpen && available !== undefined ? Math.max(0, available - resizedWidth) : undefined
  const sideWidth = measuredSideWidth ?? lastSideWidth
  // Recorded after the commit: writing the state that this render just read during the render itself is the
  // render-phase update React warns about, and a value that keeps changing never converges.
  useEffect(() => {
    if (measuredSideWidth !== undefined) setLastSideWidth(measuredSideWidth)
  }, [measuredSideWidth])

  return {
    centered: session.isDesktop,
    panel: {
      max: panelMax,
      ref: setRow,
      resizable: tabsOpen,
      resizedWidth,
      width: panelWidth,
      /** A drag to this chat panel width: the shown panel keeps the side width it leaves, else the conversation does. */
      resize(width: number) {
        if (sized && available !== undefined) return input.widths.set(sized.key, available - width)
        view.session.resize(width)
      },
    },
    side: {
      width: sideWidth,
      open: tabsOpen,
      tabs: {
        open: tabsOpen,
      },
    },
    size,
  }
}
export type SessionScreenLayout = ReturnType<typeof useSessionScreenLayout>
