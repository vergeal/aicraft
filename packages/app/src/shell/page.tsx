/** @jsxImportSource react */
import { JSX, ReactNode } from "react"
import { ParentProps } from "@aicraft/ui/react"
/**
 * The shared surface every full-page screen sits on: one flat white panel that fills the shell.
 * Keeping this in one place means a screen only chooses its content, not its frame.
 */
export function PagePanel(
  props: ParentProps<{
    className?: string
  }>,
) {
  return (
    <div
      data-slot="page-panel"
      className={`flex min-h-0 flex-1 flex-col self-stretch overflow-hidden bg-v2-background-bg-base ${props.className ?? ""}`}
    >
      {props.children}
    </div>
  )
}

/**
 * The one page title treatment: optional breadcrumb above the title, a 17px title, a 13px
 * description, and actions pinned to the trailing edge. Screens must not invent a second one.
 */
export function PageHeader(props: {
  title: string
  description?: string
  breadcrumb?: ReactNode
  actions?: ReactNode
  /** Keep the contents on the session reading measure while the rule spans the whole panel. */
  inset?: boolean
}) {
  return (
    <header
      className={`flex shrink-0 items-start gap-4 border-b border-v2-border-border-muted py-3 ${props.inset ? "" : "px-6"}`}
    >
      <div className={props.inset ? "mx-auto flex w-full max-w-session items-start gap-4 px-6" : "contents"}>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {props.breadcrumb}
          <h1 className="text-[20px] leading-[26px] font-semibold tracking-[-0.2px]">{props.title}</h1>
          {props.description ? (
            <p className="text-[13px] leading-[var(--line-height-compact)] text-v2-text-text-muted">
              {props.description}
            </p>
          ) : null}
        </div>
        {props.actions ? <div className="flex shrink-0 items-center gap-2">{props.actions}</div> : null}
      </div>
    </header>
  )
}

/** A filter row that sits directly under PageHeader, separated from the content it filters. */
export function PageToolbar(
  props: ParentProps<{
    className?: string
  }>,
) {
  return (
    <div
      className={`flex shrink-0 items-center gap-2 border-b border-v2-border-border-muted px-6 py-3 ${props.className ?? ""}`}
    >
      {props.children}
    </div>
  )
}
