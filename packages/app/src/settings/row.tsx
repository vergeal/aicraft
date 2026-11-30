/** @jsxImportSource react */
import { ReactNode, useEffect, useId, useRef } from "react"
import "@/settings/settings.css"

export interface SettingsRowProps {
  title: string | ReactNode
  description: string | ReactNode
  children: ReactNode
  align?: "start"
  /** Extra class on the row, for a page-specific layout such as a full-width field below its label. */
  className?: string
}

export function SettingsRow(props: SettingsRowProps) {
  const titleID = useId()
  const row = useRef<HTMLDivElement>(null)

  // Switch renders a <Label> only when it is given children, and a settings toggle is labelled by its row instead of
  // by the primitive. Point the control's hidden input at the row title so a screen reader announces the setting.
  useEffect(() => {
    row.current
      ?.querySelectorAll<HTMLInputElement>('[data-slot="settings-row-control"] [data-slot="switch-input"]')
      .forEach((input) => input.setAttribute("aria-labelledby", titleID))
  }, [titleID])

  return (
    <div ref={row} data-component="settings-row" data-align={props.align} className={props.className}>
      <div data-slot="settings-row-copy">
        <div data-slot="settings-row-title" id={titleID}>
          {props.title}
        </div>
        <div data-slot="settings-row-description">{props.description}</div>
      </div>
      <div data-slot="settings-row-control">{props.children}</div>
    </div>
  )
}
