/** @jsxImportSource react */
import { Menu } from "@aicraft/ui/menu"
import { useServerRowItems } from "@/runtime/plugin/servers"

/** Plugin "server.row" menu items for one server, placed inside that row's menu. */
export function ServerRowItems(props: { server: string }) {
  const items = useServerRowItems(() => props.server)
  return items.map((item) => (
    <Menu.Item
      key={item.id}
      disabled={item.enabled?.(props.server) === false}
      onSelect={() => item.run(props.server)}
    >
      {item.title}
    </Menu.Item>
  ))
}
