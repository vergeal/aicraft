/** @jsxImportSource react */
import { Menu } from "@aicraft/ui/menu"
import { Icon } from "@aicraft/ui/icon"
import type { BuiltinSlotMap } from "@aicraft/aix/gui/builtin"
import { SessionWorkspaceMenu } from "./workspace-menu"
export default function SessionLocationWorkspace(props: BuiltinSlotMap["session.location.workspace"]) {
  const location = () => (
    <>
      <Icon name={props.icon} className="text-v2-icon-icon-muted" />
      <bdi dir="auto" className="min-w-0 truncate">
        {props.label}
      </bdi>
    </>
  )
  return (
    props.session.project &&
    (!props.session.server.data.session.get(props.session.id)?.parentID ? (
      <SessionWorkspaceMenu
        sub
        session={props.session}
        project={props.session.project}
        directory={props.session.directory}
      >
        {location()}
      </SessionWorkspaceMenu>
    ) : (
      <Menu.Item disabled>{location()}</Menu.Item>
    ))
  )
}
