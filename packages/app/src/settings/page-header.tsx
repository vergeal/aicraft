/** @jsxImportSource react */
import { clsx } from "clsx"
import { JSX } from "react"
/** The heading of a settings page: one title, one short description, and any page-level actions. */
export function SettingsPageHeader(props: {
  title: string
  description?: string
  actions?: JSX.Element
  /** Stacks a page-level search field or filter below the heading. */
  stacked?: boolean
  class?: string
  children?: JSX.Element
}) {
  return (
    <div
      className="settings-tab-header"
      className={clsx({
        "settings-tab-header--stacked": props.stacked,
        [props.class ?? ""]: !!props.class,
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
