/** @jsxImportSource react */
import { useEffect } from "react"
import { Accessor } from "@aicraft/ui/react";
import { useDialog } from "@aicraft/ui/context/dialog"
import type { ComposerControls } from "@/composer/adapter"
import { setCursorPosition } from "@/composer/editor/dom"
import { promptLength } from "@/composer/prompt-parts"
import { createComposerModel } from "@/composer/model"
import { useSettings } from "@/settings/model"
import { createActiveComposerAdapter } from "./adapter"
import { useSessionQueue } from "./queue"
import { createSessionComposerRegionController } from "./session-composer-region-controller"
export function createSessionComposerController(input: {
  sessionID: string
  sessionKey: Accessor<string>
  controls: Accessor<ComposerControls>
  dock: Parameters<typeof createSessionComposerRegionController>[0]
}) {
  const settings = useSettings()
  const dialog = useDialog()
  const region = createSessionComposerRegionController(input.dock)
  let editor: HTMLDivElement | undefined
  const background = () => input.dock.state.background.steer(input.sessionID)
  const adapter = createActiveComposerAdapter({
    sessionID: input.sessionID,
    sessionKey: input.sessionKey,
    controls: input.controls,
    submitted: region.onResponseSubmit,
    background,
    setEditor: (element) => {
      editor = element
      region.setPromptRef(element)
    },
  })
  const queue = useSessionQueue({
    sessionID: input.sessionID,
    draft: adapter.state,
    working: adapter.working,
    behavior: settings.general.followUpBehavior,
    background,
    restoreFocus: (cursor) => {
      const target = editor
      if (!target) return
      requestAnimationFrame(() => {
        target.focus()
        setCursorPosition(target, cursor)
      })
    },
  })
  const composer = createComposerModel(adapter, {
    queue,
    sessionID: input.sessionID,
  })
  // This controller is recreated when a session becomes active. Wait for its draft and
  // the editor's DOM commit, without reacting to subsequent cursor or message updates.
  const ready = adapter.ready()
  useEffect(() => {
    if (!ready) return
    const frame = requestAnimationFrame(() => {
        if (!editor?.isConnected || !region.showComposer() || region.child() || dialog.active) return
        const active = document.activeElement

        // A control chosen while the session was loading owns focus now. The tab link that opened the session
        // passes focus on, unless it sits in a dialog, such as the mobile tabs drawer reopened before the composer.
        if (
          active &&
          active !== document.body &&
          active !== editor &&
          (!active.matches("[data-titlebar-tab-link]") || active.closest('[role="dialog"]'))
        )
          return
        editor.focus({
          preventScroll: true,
        })
      setCursorPosition(editor, adapter.state.cursor() ?? promptLength(adapter.state.current()))
    })
    return () => cancelAnimationFrame(frame)
  }, [ready])
  const editable = region.showComposer() && !region.child()
  // Requests hide the view without disposing its draft or queue edit.
  useEffect(() => {
    if (editable) return
    composer.clearDrag()
  }, [editable])
  return {
    region,
    queue,
    composer,
    drop: {
      active: () => editable && composer.state.drag === "active",
      input: () => composer.model.selection.current()?.capabilities.input,
    },
  }
}
export type SessionComposerController = ReturnType<typeof createSessionComposerController>
