/** @jsxImportSource react */
import { createPromptProjectController } from "@/new-session/project/selector"
import { useNewSessionLocationPicker } from "@/new-session/location/picker"
import { useTabs, type DraftTab } from "@/shell/tabs/tabs"
import { useLayout } from "@/shell/state/layout"
import { useSearchParams } from "react-router"
import { useEffect, useState } from "react"
import { useStore } from "@aicraft/ui/state/react"
import { createComposerModel } from "@/composer/model"
import { useComposerCommands } from "@/composer/commands"
import { createNewSessionComposerAdapter, createNewSessionStartStore } from "./composer-adapter"
import { NewSessionView } from "./view"
import { createNewSessionWorkspaceController } from "./workspace/controller"
import { useNewSessionCommands } from "./commands"
import { createDraftMcpControls } from "./mcp"

/** The draft-only Session page. Submitting promotes the draft into a real Session. */
export default function NewSessionPage(props: { draft: DraftTab }) {
  // The route's snapshot, not a store lookup: a promoted draft leaves the store one frame before this page unmounts,
  // and reading it again during that frame threw "Draft not found" out of the render.
  const draftId = props.draft.draftID
  // react-router hands back a plain URLSearchParams; the route's keys are read by name below.
  const [search, setSearch] = useSearchParams()
  const tabs = useTabs()
  const layout = useLayout()
  // 标签列表随打开/关闭变化，选择的工作区分支也就跟着变；冻结首帧会让页面永远读旧的分支与工作区。
  const draftTab = tabs.store.find((tab): tab is DraftTab => tab.type === "draft" && tab.draftID === draftId)
  const workspace = createNewSessionWorkspaceController({
    selectedWorktree: () => draftTab?.worktree,
    selectedBranch: () => draftTab?.branch,
    setSelectedWorktree: (worktree) => {
      if (draftId)
        tabs.updateDraft(draftId, {
          worktree,
        })
    },
    setSelectedBranch: (branch) => {
      if (draftId)
        tabs.updateDraft(draftId, {
          branch,
        })
    },
  })
  const start = tabs.state(props.draft, "new-session-start", createNewSessionStartStore)
  // The start store outlives this screen, so it cannot hold hooks itself; subscribe here and release the attempt
  // when the screen goes away.
  useStore(start.store, (state) => state)
  useEffect(() => () => start.dispose(), [start])
  const mcp = createDraftMcpControls({
    draftID: draftId,
    worktree: () => workspace.selection.value,
    preparing: () => start.view.preparingMcp,
  })
  const composer = createNewSessionComposerAdapter({
    draftID: draftId,
    worktree: () => workspace.selection.value,
    branch: () => workspace.bar.branch,
    submitted: workspace.selection.remember,
    mcp,
    start,
  })
  const model = createComposerModel(composer.adapter)
  useComposerCommands({
    model: composer.model,
  })
  const project = createPromptProjectController({
    controls: () => composer.project,
  })
  const location = useNewSessionLocationPicker({
    project,
    workspace,
    onDone: model.restoreFocus,
  })
  useNewSessionCommands({
    restoreFocus: model.restoreFocus,
    project: {
      empty: project.empty,
      open: () => location.open(),
    },
    workspace: {
      enabled: () => workspace.bar.visible,
      cycle: workspace.selection.cycle,
    },
  })
  // Focus once the draft loads. restoreFocus reads the stored cursor, so tracking it here would reapply
  // a stale cursor a frame after every key-up and yank the caret from a key pressed in that frame.
  const composerReady = composer.ready()
  useEffect(() => {
    if (!composerReady) return

    // Search projects opened this draft; the picker returns focus to the composer when it closes.
    if (layout.draft.projectSearch.take()) location.open()
    else model.restoreFocus()
  }, [composerReady])
  useEffect(() => {
    if (!composer.ready()) return
    ;(() => {
      const text = search.get("prompt") ?? undefined
      if (!text) return
      composer.adapter.state.set(
        [
          {
            type: "text",
            content: text,
            start: 0,
            end: text.length,
          },
        ],
        text.length,
      )
      setSearch((previous) => {
        const next = new URLSearchParams(previous)
        next.delete("prompt")
        return next
      })
    })()
  }, [])
  // The composer resolves its draft asynchronously; until it does, the page
  // paints nothing rather than a half-restored prompt flashing into place.
  const [promptReady, setPromptReady] = useState(false)
  useEffect(() => {
    let live = true
    void (composer.ready.promise ?? Promise.resolve(undefined)).then(() => {
      if (live) setPromptReady(true)
    })
    return () => {
      live = false
    }
  }, [composer.ready.promise])
  if (!promptReady) return null
  return (
    <div className="relative size-full overflow-hidden flex flex-col">
      <div className="flex-1 min-h-0 flex flex-col gap-2 ps-0 pe-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]">
        <NewSessionView composer={model} project={project} workspace={workspace} location={location} />
      </div>
    </div>
  )
}
