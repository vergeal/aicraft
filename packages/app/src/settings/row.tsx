/** @jsxImportSource react */
import { JSX, useEffect, useId } from "react"
import { Component } from "@aicraft/ui/react"
export interface SettingsRowProps {
  title: string | JSX.Element
  description: string | JSX.Element
  children: JSX.Element
  align?: "start"
  /** Extra class on the row, for a page-specific layout such as a full-width field below its label. */
  class?: string
}
export const SettingsRow: Component<SettingsRowProps> = (props) => {
  const titleID = useId()
  let row: HTMLDivElement | undefined

  // Switch renders a <Label> only when it is given children, and a settings toggle is labelled by its row instead of
  // by the primitive. Point the control's hidden input at the row title so a screen reader announces the setting.
  useEffect(() => {
    row
      ?.querySelectorAll<HTMLInputElement>('[data-slot="settings-row-control"] [data-slot="switch-input"]')
      .forEach((input) => input.setAttribute("aria-labelledby", titleID))
  }, [])
  return (
    <div ref={row} data-component="settings-row" data-align={props.align} className={props.class}>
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
