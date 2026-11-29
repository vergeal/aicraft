/** @jsxImportSource react */
import { useEffect } from "react"
import { useLocation } from "react-router"
import { ComposerEditor } from "@/composer/editor/editor"
import { setCursorPosition } from "@/composer/editor/dom"
import { createComposerEditor } from "@/composer/editor/interaction"
import type { PendingSession } from "@/shell/tabs/tabs"
export function PreparingComposer(props: { pending: PendingSession }) {
  const location = useLocation()
  let element: HTMLElement | undefined
  const editor = createComposerEditor({
    store: () => props.pending.composer.store,
    commands: () => [],
    context: () => [],
    searchContextFiles: () => [],
    onEditor: (value) => {
      element = value
    },
    view: {
      draftOnly: true,
      submit: {
        stopping: () => false,
        onSubmit() {},
        onStop() {},
      },
    },
  })
  // A composer that replaces this one takes over the caret: remember where it was, restore it into the new
  // editor, and hand focus over on the frame after the swap. React cannot nest a hook inside a callback, so
  // the cleanup lives in the same effect as the restore.
  const pending = props.pending
  useEffect(() => {
    if (!pending) return
    const pathname = location.pathname
    editor.restoreFocus(pending.composer.cursor())
    return () => {
      if (document.activeElement !== element) return
      const cursor = pending.composer.cursor()
      requestAnimationFrame(() => {
        if (location.pathname !== pathname) return
        const next = document.querySelector<HTMLDivElement>('[data-component="composer-editor"]')
        if (!next || next === element) return
        next.focus()
        setCursorPosition(next, cursor ?? 0)
      })
    }
  }, [pending])
  return (
    <div data-component="session-composer-dock" className="w-full shrink-0 bg-v2-background-bg-base pb-3">
      <div className="mx-auto w-full px-3 md:max-w-session">
        <ComposerEditor controller={editor} modelControlsVisible={false} />
      </div>
    </div>
  )
}
