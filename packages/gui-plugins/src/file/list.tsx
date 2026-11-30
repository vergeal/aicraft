/** @jsxImportSource react */
import { createFileTreeIconResolver } from "@pierre/trees"
import { useState } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { defaultRangeExtractor, type Range } from "@tanstack/react-virtual"
import { getDirectory, getFilename } from "@aicraft/util/path"
import type { ChangeKind } from "@aicraft/aix/gui/review"
import { useKeyed, usePlugin, type MountedSession, type SessionScreen } from "@aicraft/aix/gui"
import { OpenInAppContextMenuV2, useOpenInApp } from "./open-in-app"
import { resolveOpenInAppPath } from "./path"
import { FILE_TREE_ICONS } from "./material-icons"
import { FILE_TREE_ROW_HEIGHT, kindChange, normalizeFileTreeV2Path } from "./tree-model"
const kindLabel = (kind: ChangeKind) => {
  if (kind === "add") return "A"
  if (kind === "del") return "D"
  return "M"
}
function virtualScrollElement(root: HTMLElement | undefined) {
  return root?.isConnected ? root.closest<HTMLDivElement>("[data-scrollable]") : null
}

// Drives the highlight/selection of the flat search-result list from the filter
// input's keyboard events.
export function applyFileListKeyDown(
  event: KeyboardEvent,
  files: readonly string[],
  highlighted: string | undefined,
  options: {
    onHighlight: (path: string) => void
    onSelect: (path: string) => void
  },
) {
  if (files.length === 0) return
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const currentIndex = highlighted ? files.indexOf(highlighted) : -1
    const delta = event.key === "ArrowDown" ? 1 : -1
    const start = currentIndex === -1 ? (delta > 0 ? 0 : files.length - 1) : currentIndex + delta
    const index = Math.max(0, Math.min(files.length - 1, start))
    options.onHighlight(files[index]!)
    event.preventDefault()
    return
  }
  if (event.key !== "Enter") return
  const target = highlighted ?? files[0]
  if (!target) return
  options.onSelect(target)
  event.preventDefault()
}

// Flat list for filtered search results: reuses data-component and row data-slots
// so file-tree.css styles its rows and sticky change badges.
export default function SessionFileList(props: {
  session: MountedSession
  screen: SessionScreen
  files: readonly string[]
  active?: string
  highlighted?: string
  kinds?: ReadonlyMap<string, ChangeKind>
  id?: string
  role?: "listbox"
  optionID?: (path: string) => string
  onFileClick: (path: string) => void
  onFileDoubleClick?: (path: string) => void
}) {
  const ctx = usePlugin()
  // `useOpenInApp` is a hook: it must run on every render, so the desktop-only value is chosen after the call.
  const openInApp = useOpenInApp({
    session: props.session,
    path: props.screen.file.root,
  })
  const openIn = ctx.desktop ? openInApp : undefined
  const active = () => normalizeFileTreeV2Path(props.active ?? "")
  const highlighted = () => normalizeFileTreeV2Path(props.highlighted ?? "")
  // 文件列表随搜索和目录变化，规范化结果必须每次渲染重算，冻结首渲染会让高亮滚动永远指向旧列表。
  const normalized = props.files.map(normalizeFileTreeV2Path)
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const [focused, setFocused] = useState<string>()
  const iconResolver = createFileTreeIconResolver(FILE_TREE_ICONS)
  const spriteSheet = FILE_TREE_ICONS.spriteSheet
  const virtualizer = useVirtualizer({
    count: props.files.length,
    getScrollElement: () => virtualScrollElement(root ?? undefined),
    estimateSize: () => FILE_TREE_ROW_HEIGHT,
    gap: 2,
    overscan: 10,
    getItemKey: (index: number) => props.files[index] ?? index,
    rangeExtractor: (range: Range) => {
      const indexes = [...defaultRangeExtractor(range)]
      const index = focused ? props.files.indexOf(focused) : -1
      if (index < 0 || indexes.includes(index)) return indexes
      return [...indexes, index].sort((a, b) => a - b)
    },
  })

  // Keeps the highlighted result in the virtualized viewport.
  useKeyed(
    () => {
      const index = normalized.indexOf(highlighted())
      return index < 0
        ? undefined
        : {
            index,
          }
    },
    (target) =>
      queueMicrotask(() => {
        const items = virtualizer.getVirtualItems()
        const visible =
          items.length > 0 && target.index >= items[0].index && target.index <= items[items.length - 1].index
        if (visible) return
        virtualizer.scrollToIndex(target.index, {
          align: "auto",
        })
      }),
  )
  // 虚拟行随滚动窗口变化，冻结首渲染会让列表永远只画第一屏的行。
  const virtualItems = virtualizer.getVirtualItems()
  const virtualItemByKey = new Map(virtualItems.map((item) => [item.key, item] as const))
  const virtualRowKeys = virtualItems.map((item) => item.key)
  const resolveContextPath = (event: MouseEvent) => {
    for (const target of event.composedPath()) {
      if (target instanceof HTMLElement && target.dataset.slot === "file-tree-v2-row" && target.dataset.path) {
        return resolveOpenInAppPath(props.screen.file.root, target.dataset.path)
      }
    }
  }
  return (
    <OpenInAppContextMenuV2 state={openIn} resolvePath={resolveContextPath}>
      <div
        ref={setRoot}
        id={props.id}
        role={props.role}
        data-component="file-tree-v2"
        data-total-rows={props.files.length}
        style={{
          position: "relative",
          height: `${virtualizer.getTotalSize()}px`,
        }}
      >
        <div aria-hidden="true" className="hidden" dangerouslySetInnerHTML={{ __html: spriteSheet }} />
        {virtualRowKeys.map((key) => {
          const path = String(key)
          const value = normalizeFileTreeV2Path(path)
          const icon = () => iconResolver.resolveIcon("file-tree-icon-file", value)
          const selected = () => (highlighted() ? highlighted() === value : active() === value)
          const highlightedRow = () => highlighted() === value
          const current = props.kinds?.get(value)
          const directory = () => (value.includes("/") ? getDirectory(value) : undefined)
          const filename = () => getFilename(value)
          return (
            virtualItemByKey.get(key) && (
              <div
                style={{
                  position: "absolute",
                  top: "0",
                  insetInlineStart: "0",
                  width: "100%",
                  minWidth: "max-content",
                  height: `${virtualItemByKey.get(key)?.size ?? FILE_TREE_ROW_HEIGHT}px`,
                  transform: `translateY(${virtualItemByKey.get(key)?.start ?? 0}px)`,
                }}
              >
                <button
                  type="button"
                  id={props.optionID?.(path)}
                  role={props.role ? "option" : undefined}
                  aria-selected={props.role ? selected() : undefined}
                  data-slot="file-tree-v2-row"
                  data-path={path}
                  data-selected={selected() ? "" : undefined}
                  data-highlighted={highlightedRow() ? "" : undefined}
                  style={{ paddingInlineStart: 8 }}
                  onFocus={() => setFocused(path)}
                  onBlur={() => setFocused(undefined)}
                  onClick={() => props.onFileClick(path)}
                  onDoubleClick={() => props.onFileDoubleClick?.(path)}
                >
                  <svg
                    aria-hidden="true"
                    viewBox={icon().viewBox ?? "0 0 16 16"}
                    width="16"
                    height="16"
                    data-icon-name={icon().remappedFrom ?? icon().name}
                    className="size-4 shrink-0"
                  >
                    <use href={`#${icon().name}`} />
                  </svg>
                  <span data-slot="file-tree-v2-label" className="flex flex-1 shrink-0 items-center whitespace-nowrap">
                    {directory() && <span className="text-12-medium text-text-muted shrink-0">{directory()}</span>}
                    <span className="text-12-medium text-text-base shrink-0">{filename()}</span>
                  </span>
                  {current ? (
                    <span data-slot="file-tree-v2-change" data-change={kindChange(current)}>
                      {kindLabel(current)}
                    </span>
                  ) : (
                    <span data-slot="file-tree-v2-end" />
                  )}
                </button>
              </div>
            )
          )
        })}
      </div>
    </OpenInAppContextMenuV2>
  )
}
