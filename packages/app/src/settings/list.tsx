/** @jsxImportSource react */
import { JSX } from "react"
import { Component } from "@aicraft/ui/react"
export const SettingsList: Component<{
  children: JSX.Element
  variant?: "catalog"
}> = (props) => {
  return (
    <div data-component="settings-list" data-variant={props.variant}>
      {props.children}
    </div>
  )
}
