/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { useEffect, useState, type CSSProperties } from "react"
import { useResizeObserver } from "@aicraft/ui/react"

import { LineCommentEditor } from "@aicraft/ui/line-comment"
import { MenuScroll } from "@aicraft/ui/menu-scroll"
import { useLanguage } from "@/runtime/i18n/language"
import type { ComposerQuoteAnchor } from "@aicraft/aix/gui"
import type { ComposerDelivery } from "../adapter"
const IS_MAC = /(Mac|iPod|iPhone|iPad)/.test(navigator.platform)
const sendLabels = {
  queue: "session.quote.queue",
  steer: "session.quote.steer",
  send: "session.quote.send",
} as const
const GAP = 8
const WIDTH = 320
export function QuoteCommentEditor(props: {
  anchor: HTMLElement
  source?: ComposerQuoteAnchor
  text: string
  comment: string
  mention: (query: string) => Promise<string[]>
  onSubmit: (comment: string) => void
  onClose: (focus?: boolean) => void
  send?: {
    available: boolean
    delivery: ComposerDelivery | undefined
    onSubmit: (comment: string) => Promise<boolean>
  }
}) {
  const language = useLanguage()
  const [state, setState] = useState<{
    draft: string
    rect: { top: number; bottom: number; left: number }
    viewport: number
    viewportHeight: number
    revision: number
    height: number
    openingHeight: number
    sending: boolean
    failed: boolean
  }>({
    draft: props.comment,
    rect: bounds(props.anchor),
    viewport: window.innerWidth,
    viewportHeight: window.innerHeight,
    revision: 0,
    height: 0,
    openingHeight: 0,
    sending: false,
    failed: false,
  })
  const width = () => Math.min(WIDTH, state.viewport - GAP * 2)
  // DOM 滚动不是响应式的，坐标只能按当前测量结果每次渲染重算；冻结首渲染会让 source 永远停在
  // openingHeight 为 0 的那一次（也就是 undefined），气泡再也贴不住引用文本。
  const source = (() => {
    void state.revision
    if (!state.openingHeight) return
    return props.source?.({
      width: width(),
      height: state.openingHeight,
    })
  })()
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  let element: HTMLElement | undefined
  // The comment sizes itself from its content, so its rendered height is read after every render that grows it.
  useResizeObserver(() => [box], () => {
    if (!box) return
    setState((current) => ({
      ...current,
      height: box.offsetHeight,
      openingHeight: current.openingHeight || box.offsetHeight,
    }))
  })
  let frame: number | undefined
  let mounted = true
  const schedule = () => {
    if (frame !== undefined) return
    frame = requestAnimationFrame(() => {
      frame = undefined
      setState((current) => ({
        ...current,
        rect: bounds(props.anchor),
        viewport: window.innerWidth,
        viewportHeight: window.innerHeight,
        revision: current.revision + 1,
      }))
    })
  }
  useEffect(() => {
    return () => {
      mounted = false
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [])
  // Anything that can move the anchor re-measures it; a press outside the comment closes it while it is untouched.
  useResizeObserver(() => [props.anchor.parentElement], schedule)
  const anchor = props.anchor
  const onClose = props.onClose
  const comment = props.comment
  const sending = state.sending
  const draft = state.draft
  useEffect(() => {
    window.addEventListener("resize", schedule)
    document.addEventListener("scroll", schedule, { capture: true, passive: true })
    const onPointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target
      if (target instanceof Node && (element?.contains(target) || anchor.contains(target))) return
      if (!sending && draft.trim() === comment.trim()) onClose()
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => {
      window.removeEventListener("resize", schedule)
      document.removeEventListener("scroll", schedule, { capture: true })
      document.removeEventListener("pointerdown", onPointerDown)
    }
  }, [schedule, anchor, onClose, comment, sending, draft])
  const left = () => Math.min(Math.max(source?.left ?? state.rect.left, GAP), state.viewport - width() - GAP)
  // Preserve the opening bottom edge as the draft grows upward.
  const bottom = (() => {
    const above = state.rect.top - state.openingHeight - GAP
    const desired = source?.top ?? (above >= GAP ? above : state.rect.bottom + GAP)
    return Math.min(state.viewportHeight - GAP, Math.max(GAP + state.openingHeight, desired + state.openingHeight))
  })()
  const availableHeight = () => Math.max(0, bottom - GAP)
  const top = () => Math.max(GAP, bottom - state.height)
  // 可用性与投递方式来自当前选择，文案来自当前语言；冻结首渲染会让按钮一直显示旧状态。
  const alternateSubmit = (() => {
    const send = props.send
    if (!send) return
    return {
      label: language.t(sendLabels[send.delivery ?? "send"]),
      keys: [IS_MAC ? "⌘" : language.t("common.key.ctrl"), "⏎"],
      disabled: !send.available,
      onSubmit: async (comment: string) => {
        setState((current) => ({ ...current, sending: true, failed: false }))
        const sent = await send.onSubmit(comment)
        if (!mounted) return
        setState((current) => ({ ...current, sending: false, failed: !sent }))
        if (sent) props.onClose()
      },
    }
  })()
  return createPortal(
    <div
      ref={(value) => {
        element = value ?? undefined
        if (value) setBox(value)
      }}
      data-component="composer-quote-comment"
      data-prevent-autofocus
      className="fixed z-50"
      style={{
        top: `${top()}px`,
        left: `${left()}px`,
        width: `${width()}px`,
        maxHeight: `${availableHeight()}px`,
        // A custom property; React's style type only knows the standard ones.
        ["--line-comment-max-height" as string]: `${availableHeight()}px`,
        // Transparent rather than hidden while unmeasured, so the comment field can take focus as it mounts.
        opacity: state.height === 0 ? 0 : undefined,
      } as CSSProperties}
    >
      <MenuScroll
        className="rounded-[8px] shadow-[var(--v2-elevation-floating)]"
        style={{
          maxHeight: `${availableHeight()}px`,
        }}
      >
        <LineCommentEditor
          variant="compact"
          style={
            {
              "--line-comment-preview-lines": props.source ? 2 : 4,
            } as CSSProperties
          }
          value={state.draft}
          onInput={(value) => setState((current) => ({ ...current, draft: value }))}
          onCancel={() => props.onClose(true)}
          onSubmit={props.onSubmit}
          submitting={state.sending}
          alternateSubmit={alternateSubmit}
          placeholder={language.t("session.quote.optionalCommentPlaceholder")}
          submitLabel={language.t(
            props.comment.trim()
              ? "common.save"
              : state.draft.trim()
                ? "session.quote.addComment"
                : "session.quote.done",
          )}
          allowEmpty
          mention={{
            items: props.mention,
          }}
          selection={<span dir="auto">{props.text}</span>}
        />
        {state.failed && (
          <p
            role="alert"
            className="rounded-b-[8px] bg-v2-background-bg-layer-01 px-3 pb-3 text-[12px] leading-[var(--line-height-compact)] text-v2-text-text-base"
          >
            {language.t("session.quote.sendFailed")}
          </p>
        )}
      </MenuScroll>
    </div>,
    document.body,
  )
}
function bounds(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  return {
    top: rect.top,
    bottom: rect.bottom,
    left: rect.left,
  }
}
