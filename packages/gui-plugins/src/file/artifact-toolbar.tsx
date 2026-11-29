import { useState } from "react"
import { produce } from "immer"
import { createPortal } from "react-dom"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Menu } from "@aicraft/ui/menu"
import { Tooltip } from "@aicraft/ui/tooltip"
import { showToast } from "@aicraft/ui/toast"
import { artifactKind } from "@aicraft/util/artifact"
import { getFilename } from "@aicraft/util/path"
import { usePlugin, type MountedSession, type SessionScreen } from "@aicraft/aix/gui"
import { current, useShared } from "./context"
import { OpenInAppMenuItemsV2, useOpenInApp } from "./open-in-app"
import { resolveOpenInAppPath, workspaceFileUrl } from "./path"
/** @jsxImportSource react */
export function ArtifactToolbar(props: {
  session: MountedSession
  screen: SessionScreen
  path: string
  text?: string
  mode: "preview" | "source"
  onModeChange?: (mode: "preview" | "source") => void
  meta: string[]
  html: boolean
}) {
  const ctx = usePlugin()
  const shared = useShared()
  const [store, setStore] = useState(() => ({
    open: false,
  }))
  const path = () => resolveOpenInAppPath(props.screen.file.root, props.path)
  const kind = () => artifactKind(props.path)
  const apps = useOpenInApp({
    get session() {
      return props.session
    },
    path: path(),
  })
  const browser = () => {
    if (!props.html) return
    const pane = current(shared.browser())
    return pane?.canOpen(props.session, props.path) ? pane : undefined
  }
  const modeLabel = () => ctx.t(props.mode === "preview" ? "view.viewSource" : "view.viewPreview")
  const toggleMode = () => props.onModeChange?.(props.mode === "preview" ? "source" : "preview")
  const failed = () => {
    if (ctx.signal.aborted) return
    showToast({
      variant: "error",
      title: ctx.t("common.requestFailed"),
    })
  }
  const copy = (text: string) => {
    void ctx.system
      .copy(text)
      .then(() => {
        if (ctx.signal.aborted) return
        showToast({
          variant: "success",
          title: ctx.t("common.copied"),
        })
      })
      .catch(failed)
  }
  return (
    <div data-slot="artifact-toolbar" data-menu-open={store.open || undefined}>
      <div data-slot="artifact-filename" title={props.path}>
        <bdi>{getFilename(props.path)}</bdi>
      </div>
      <div data-slot="artifact-toolbar-trailing">
        <div data-slot="artifact-metadata">
          {props.meta.map((item, index) => (
            <>
              {index > 0 && <span aria-hidden>·</span>}
              <bdi className="truncate" title={item}>
                {item}
              </bdi>
            </>
          ))}
        </div>
        <div data-slot="artifact-toolbar-actions">
          {props.onModeChange && (
            <Tooltip value={modeLabel()}>
              <IconButton
                data-slot="artifact-mode-toggle"
                variant="ghost-muted"
                size="large"
                aria-label={modeLabel()}
                onClick={toggleMode}
                icon={<Icon name={props.mode === "preview" ? "outline-code-brackets" : "outline-eye"} size="normal" />}
              />
            </Tooltip>
          )}
          {props.text !== undefined && (
            <Tooltip value={<span>{ctx.t("view.copyContent")}</span>}>
              <IconButton
                variant="ghost-muted"
                size="large"
                aria-label={ctx.t("view.copyContent")}
                onClick={() => copy(props.text ?? "")}
                icon={<Icon name="outline-copy" size="normal" />}
              />
            </Tooltip>
          )}
          <Menu
            open={store.open}
            onOpenChange={(open) =>
              setStore((store) =>
                produce(store, (d) => {
                  d.open = open
                }),
              )
            }
          >
            <Menu.Trigger asChild>
              <IconButton
                variant="ghost-muted"
                size="large"
                aria-label={ctx.t("view.actions")}
                icon={<Icon name="outline-dots" size="normal" />}
              />
            </Menu.Trigger>
            {createPortal(
              <Menu.Content className="artifact-actions-menu">
                {props.text !== undefined && (
                  <Menu.Item
                    onSelect={() => {
                      void ctx.system
                        .save({
                          name: getFilename(props.path),
                          content: props.text ?? "",
                        })
                        .catch(failed)
                    }}
                  >
                    {ctx.t("view.download")}
                  </Menu.Item>
                )}
                {props.onModeChange && <Menu.Item onSelect={toggleMode}>{modeLabel()}</Menu.Item>}
                {browser() && (
                  <Menu.Item
                    onSelect={() =>
                      browser()?.open(props.session, workspaceFileUrl(props.screen.file.root, props.path))
                    }
                  >
                    {ctx.t("view.openInBrowser")}
                  </Menu.Item>
                )}
                {apps.canOpen && (
                  <Menu.Item onSelect={() => apps.openPath("finder", path(), true)} disabled={apps.opening}>
                    {ctx.t("view.reveal", {
                      app: apps.options[0].label,
                    })}
                  </Menu.Item>
                )}
                <Menu.Item onSelect={() => copy(path())}>{ctx.t("open.copyPath")}</Menu.Item>
                {apps.canOpen && kind() !== "audio" && kind() !== "video" && (
                  <Menu.Sub>
                    <Menu.SubTrigger disabled={apps.opening}>{ctx.t("open.in")}</Menu.SubTrigger>
                    {createPortal(
                      <Menu.SubContent className="open-in-app-v2-menu">
                        <OpenInAppMenuItemsV2
                          state={apps}
                          copyPath={false}
                          close={() =>
                            setStore((store) =>
                              produce(store, (d) => {
                                d.open = false
                              }),
                            )
                          }
                        />
                      </Menu.SubContent>,
                      document.body,
                    )}
                  </Menu.Sub>
                )}
              </Menu.Content>,
              document.body,
            )}
          </Menu>
        </div>
      </div>
    </div>
  )
}
