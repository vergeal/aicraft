/** @jsxImportSource react */
import { JSX } from "react" // Plugin settings pages render inside the app's settings panel, which brings these styles and caps the width.
import "@/settings/settings.css"
export function SettingsPanel(props: { children: JSX.Element }) {
  return <div className="settings-panel h-screen max-w-[800px] bg-v2-background-bg-base">{props.children}</div>
}
