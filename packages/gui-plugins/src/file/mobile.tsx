/** @jsxImportSource react */
import { useMemo } from "react"
import { Button } from "@aicraft/ui/button"
import { Tabs } from "@aicraft/ui/tabs"
import { getFilename } from "@aicraft/util/path"
import type { ChangeKind } from "@aicraft/aix/gui/review"
import { usePlugin, usePanel, type MountedSession, type SessionScreen } from "@aicraft/aix/gui"
import { SessionFileBrowserTab } from "./browser"
import { useShared } from "./context"
import { fileTabPath, isFileTab } from "./path"
const OPEN_FILE_TAB = "open-file"
export default function SessionMobileFiles(props: { session: MountedSession; screen: SessionScreen }) {
  const ctx = usePlugin()
  const layout = ctx.layout
  const shared = useShared()
  const panel = usePanel()
  const file = props.screen.file
  // 打开的文件标签随时增删，冻结首渲染会让移动端的标签条停在第一次的列表上。
  const opened = panel.open().filter(isFileTab)
  // The selected side tab when it is a file tab. A gone selection falls back to the first file tab.
  const activeFileTab = useMemo(() => opened.find((id) => shared.active(props.session, id)), [opened])
  const browsing = () => shared.filter.browsing(props.session.key) || !activeFileTab
  const active = useMemo(() => {
    const id = activeFileTab
    return id ? fileTabPath(file, id) : undefined
  }, [activeFileTab])
  const kinds = new Map<string, ChangeKind>()
  const open = (path: string) => {
    shared.open(props.session, path)
  }
  return (
    <div data-slot="session-mobile-files" data-browsing={browsing()} className="flex h-full min-h-0 flex-col">
      <div data-slot="session-mobile-files-header" className="relative flex h-10 shrink-0 items-center">
        <Button
          size="small"
          variant="ghost"
          className="shrink-0 mx-2"
          onClick={() => shared.filter.setBrowsing(props.session.key, true)}
          aria-pressed={browsing()}
        >
          {ctx.t("tree.all")}
        </Button>
        <Tabs
          value={browsing() ? OPEN_FILE_TAB : activeFileTab}
          onValueChange={(id) => {
            // Kobalte falls back to a file tab when the browse view has no trigger.
            if (browsing()) return
            if (id === OPEN_FILE_TAB) return
            open(fileTabPath(file, id))
          }}
          variant="line"
          className="min-w-0 flex-1 !h-auto"
        >
          <Tabs.List aria-label={ctx.t("mobile.openTabs")} className="!h-10 !px-0 overflow-x-auto">
            {opened.map((id) => (
              <Tabs.Trigger
                value={id}
                onClick={() => open(fileTabPath(file, id))}
                className="shrink-0 max-w-48"
                classes={{
                  button: "min-w-0",
                }}
                closeButton={
                  <Tabs.CloseButton
                    aria-label={ctx.t("common.closeTab")}
                    onClick={() => layout.close(`file:${id}`, props.session)}
                  />
                }
              >
                <span dir="ltr" className="truncate">
                  {getFilename(fileTabPath(file, id))}
                </span>
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </Tabs>
      </div>
      <div className="min-h-0 flex-1">
        <SessionFileBrowserTab
          mobile
          session={props.session}
          screen={props.screen}
          id={activeFileTab}
          placeholder={browsing()}
          active={active}
          kinds={kinds}
          state={{
            opened: browsing,
            width: () => 240,
            transition: () => false,
            resize: () => undefined,
            toggle: () => shared.filter.setBrowsing(props.session.key, !browsing()),
          }}
          onSelect={open}
          onSelectPermanent={open}
          focusRequest={() =>
            shared.filter.focusRequest({
              placement: "mobile",
              sessionKey: props.session.key,
              browsing: browsing(),
              visible: panel.visible(),
            })
          }
        />
      </div>
    </div>
  )
}
