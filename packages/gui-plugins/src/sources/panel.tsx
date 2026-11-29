/** @jsxImportSource react */
import { useMemo } from "react"
import { turnMessages, turnSources } from "@aicraft/session-ui/sources"
import { sourcesExperiment } from "@aicraft/session-ui/sources/experiment"
import { SourcesPanel } from "@aicraft/session-ui/sources/panel"
import { usePlugin, type MountedSession } from "@aicraft/aix/gui"
import type Sources from "./index"
import { Browser } from "@aicraft/aix/gui/browser"
export default function SourcesTab(props: { session: MountedSession; from: string }) {
  const ctx = usePlugin<typeof Sources>()
  const sources = useMemo(
    () => turnSources(turnMessages(props.session.server.data.session.message.list(props.session.id), props.from)),
    [],
  )
  const open = (url: string) => {
    const pane = ctx.use(Browser)()
    if (pane.status === "active" && pane.value.canOpen(props.session)) return pane.value.open(props.session, url)
    ctx.system.openExternal(url)
  }
  return (
    <div className="flex h-full min-h-0 flex-col bg-v2-background-bg-base" data-slot="session-sources-panel">
      <div className="min-h-0 flex-1 overflow-y-auto" data-scrollable>
        <SourcesPanel sources={sources} icons={sourcesExperiment.icons} onOpen={open} />
      </div>
    </div>
  )
}
