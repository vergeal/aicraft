/** @jsxImportSource react */
import { Icon, type IconProps } from "@aicraft/ui/icon"
import { JSX, ReactNode } from "react"
/** A quiet empty or error state shared by the catalog pages. */
export function ExploreStatus(props: {
  icon: IconProps["name"]
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="explore-status">
      <Icon name={props.icon} size="small" className="explore-status-icon" />
      <p className="explore-status-title">{props.title}</p>
      <p className="explore-status-description">{props.description}</p>
      {props.action}
    </div>
  )
}
