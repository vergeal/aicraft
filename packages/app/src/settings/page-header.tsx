/** @jsxImportSource react */
import { clsx } from "clsx"
import { ReactNode } from "react"
import "@/settings/settings.css"

/** The heading of a settings page: one title, one short description, and any page-level actions. */
export function SettingsPageHeader(props: {
  title: string
  description?: string
  actions?: ReactNode
  /** Stacks a page-level search field or filter below the heading. */
  stacked?: boolean
  className?: string
  children?: ReactNode
}) {
  return (
    <div
      className={clsx("settings-tab-header", {
        "settings-tab-header--stacked": props.stacked,
        [props.className ?? ""]: !!props.className,
      })}
    >
      <div className="settings-tab-header-row">
        <div className="settings-tab-header-copy">
          <h2 className="settings-tab-title">{props.title}</h2>
          {props.description && <p className="settings-tab-description">{props.description}</p>}
        </div>
        {props.actions && <div className="settings-tab-header-actions">{props.actions}</div>}
      </div>
      {props.children}
    </div>
  )
}
