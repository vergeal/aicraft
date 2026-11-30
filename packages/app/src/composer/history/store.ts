/** @jsxImportSource react */
import { snapshot, type Store } from "@aicraft/ui/state"
import type { Prompt } from "@/composer/state"
import { Persist, usePersisted } from "@/runtime/persistence/storage"
import {
  clonePromptHistoryComments,
  prependHistoryEntry,
  removeHistoryEntry,
  type PromptHistoryComment,
  type PromptHistoryStoredEntry,
} from "./entry"
import { clonePrompt } from "../prompt-parts"
import { PromptHistoryState } from "../schema"
export type ComposerHistoryStore = {
  entries: (mode: "normal" | "shell") => PromptHistoryStoredEntry[]
  add: (prompt: Prompt, mode: "normal" | "shell", comments: PromptHistoryComment[]) => void
  remove: (prompt: Prompt, mode: "normal" | "shell", comments: PromptHistoryComment[]) => void
}
type PromptHistoryState = typeof PromptHistoryState.Type
function createComposerHistoryStore(
  normal: Store<PromptHistoryState>,
  setNormal: (entries: PromptHistoryState["entries"]) => void,
  shell: Store<PromptHistoryState>,
  setShell: (entries: PromptHistoryState["entries"]) => void,
): ComposerHistoryStore {
  return {
    entries: (mode) => snapshot(mode === "shell" ? shell : normal).entries,
    add(prompt, mode, comments) {
      const current = snapshot(mode === "shell" ? shell : normal).entries
      const setCurrent = mode === "shell" ? setShell : setNormal
      const next = prependHistoryEntry(current, prompt, comments)
      if (next === current) return
      setCurrent(next)
    },
    remove(prompt, mode, comments) {
      const current = snapshot(mode === "shell" ? shell : normal).entries
      const setCurrent = mode === "shell" ? setShell : setNormal
      const next = removeHistoryEntry(current, prompt, comments)
      if (next === current) return
      setCurrent(next)
    },
  }
}
export function createComposerHistory(scope: { directory: string; sessionID?: string }) {
  const [normal, setNormal, normalInit] = usePersisted(
    Persist.prompt(Persist.scoped(scope.directory, scope.sessionID, "prompt-history")),
    PromptHistoryState,
    {
      entries: [],
    },
  )
  const [shell, setShell, shellInit] = usePersisted(
    Persist.prompt(Persist.scoped(scope.directory, scope.sessionID, "prompt-history-shell")),
    PromptHistoryState,
    {
      entries: [],
    },
  )
  const history = createComposerHistoryStore(
    normal,
    (entries) => setNormal({ entries }),
    shell,
    (entries) => setShell({ entries }),
  )
  return {
    ...history,
    add(prompt: Prompt, mode: "normal" | "shell", comments: PromptHistoryComment[]) {
      const ready = mode === "shell" ? shellInit : normalInit
      if (!(ready instanceof Promise)) return history.add(prompt, mode, comments)
      const saved = clonePrompt(prompt)
      const metadata = clonePromptHistoryComments(comments)
      void ready.then(() => history.add(saved, mode, metadata))
    },
    remove(prompt: Prompt, mode: "normal" | "shell", comments: PromptHistoryComment[]) {
      const ready = mode === "shell" ? shellInit : normalInit
      if (!(ready instanceof Promise)) return history.remove(prompt, mode, comments)
      const saved = clonePrompt(prompt)
      const metadata = clonePromptHistoryComments(comments)
      void ready.then(() => history.remove(saved, mode, metadata))
    },
  }
}
