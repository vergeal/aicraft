/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Menu } from "@aicraft/ui/menu"
import { useServerAddItems } from "@/runtime/plugin/servers"
import { useLanguage } from "@/runtime/i18n/language"

/** The add-server button; plugins that add their own kinds of server turn it into a menu. */
export function AddServerMenu(props: { onAddServer: () => void; compact?: boolean }) {
  const language = useLanguage()
  const items = useServerAddItems()
  return items.length > 0 ? (
    <Menu>
      <Menu.Trigger asChild>
        {props.compact ? (
          <IconButton
            variant="ghost-muted"
            size="small"
            icon={<Icon name="plus" />}
            aria-label={language.t("dialog.server.add.button")}
          />
        ) : (
          <Button variant="contrast" icon="plus">
            {language.t("dialog.server.add.button")}
          </Button>
        )}
      </Menu.Trigger>
      {createPortal(
        <Menu.Content side="bottom" align="end" sideOffset={4}>
          <Menu.Item onSelect={props.onAddServer}>{language.t("dialog.server.add.button")}</Menu.Item>
          {items.map((item) => (
            <Menu.Item key={item.id} onSelect={() => item.run()}>
              {item.title}
            </Menu.Item>
          ))}
        </Menu.Content>,
        document.body,
      )}
    </Menu>
  ) : props.compact ? (
    <IconButton
      variant="ghost-muted"
      size="small"
      icon={<Icon name="plus" />}
      aria-label={language.t("dialog.server.add.button")}
      onClick={props.onAddServer}
    />
  ) : (
    <Button variant="contrast" icon="plus" onClick={props.onAddServer}>
      {language.t("dialog.server.add.button")}
    </Button>
  )
}
