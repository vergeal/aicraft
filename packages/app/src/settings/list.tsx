/** @jsxImportSource react */
import { ReactNode } from "react"
import "@/settings/settings.css"

export function SettingsList(props: { children: ReactNode; variant?: "catalog" }) {
  return (
    <div data-component="settings-list" data-variant={props.variant}>
      {props.children}
    </div>
  )
}
