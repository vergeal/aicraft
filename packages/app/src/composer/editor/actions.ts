/** @jsxImportSource react */
import { snapshot, type Store } from "@aicraft/ui/state";
import { Accessor } from "@aicraft/ui/react";
import type {
  ComposerAgentPart,
  ComposerFilePart,
  ComposerSkillPart,
  ComposerSessionPart,
  ComposerPersistedState,
  ComposerPrompt,
} from "../types"
import { isAttachment, promptLength } from "../prompt-parts"
// The setter the persisted composer store exposes: a path form (`set("cursor", n)`), a partial write, and a
// function that returns the next value.
export type ComposerStateSetter = ((
  ...args:
    | [key: string, value: unknown]
    | [key: string, key: string, value: unknown]
    | [key: string, update: (value: never) => unknown]
    | [update: (state: ComposerPersistedState) => Partial<ComposerPersistedState>]
    | [value: Partial<ComposerPersistedState>]
) => void) & { (): never }

// A caller may hold the store itself or the plain value (a component keeps the value in React state), and either may be
// behind an accessor.
type ComposerStateStore = [
  Store<ComposerPersistedState> | ComposerPersistedState | Accessor<Store<ComposerPersistedState> | ComposerPersistedState>,
  ComposerStateSetter,
]
export type ComposerStateStoreInput = ComposerStateStore | Accessor<ComposerStateStore>
export function createComposerEditorActions(input: ComposerStateStoreInput) {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- this typed union explicitly accepts either a store tuple or an accessor
  const tuple = () => (typeof input === "function" ? input() : input)
  const store = () => {
    const current = tuple()[0]

    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- resolve the accessor branch of the typed store union
    const resolved = typeof current === "function" ? (current as Accessor<Store<ComposerPersistedState> | ComposerPersistedState>)() : current
    // A plain value has no store to snapshot; a store object is read through its own snapshot.
    return "getState" in resolved ? snapshot(resolved as Store<ComposerPersistedState>) : (resolved as ComposerPersistedState)
  }
  // The store's current value; reads never go through the store object itself.
  const value = () => store()
  const setStore = () => tuple()[1]
  const clearRetry = () => {
    if ((() => value().retry)() !== undefined) setStore()("retry", undefined)
  }
  return {
    get state() {
      return value()
    },
    setPrompt(prompt: ComposerPrompt, cursor?: number) {
      // Persisted setters encode on every call, even inside a reactive batch.
      const update: Partial<ComposerPersistedState> = {
        prompt,
        retry: undefined,
      }
      if (cursor !== undefined) update.cursor = cursor
      ;(() => setStore()(update))()
    },
    setCursor(cursor: number) {
      if ((() => value().cursor)() === cursor) return
      setStore()("cursor", cursor)
    },
    setMode(mode: "normal" | "shell") {
      if ((() => value().mode === mode && value().retry === undefined)()) return
      setStore()({
        mode,
        retry: undefined,
      })
    },
    setText(content: string) {
      ;(() =>
        setStore()((state) => ({
          prompt: [
            {
              type: "text",
              content,
              start: 0,
              end: content.length,
            },
            ...state.prompt.filter(isAttachment),
          ],
          cursor: content.length,
          retry: undefined,
        })))()
    },
    addText(content: string) {
      const cursor = value().cursor ?? promptLength(value().prompt)
      ;(() =>
        setStore()((state) => ({
          prompt: insertText(state.prompt, cursor, content),
          cursor: cursor + content.length,
          retry: undefined,
        })))()
    },
    // Removes `content` from just before the cursor, when it is there, leaving every other part as it was.
    removeTextBefore(content: string) {
      const cursor = value().cursor ?? promptLength(value().prompt)
      const prompt = removeTextBefore(value().prompt, cursor, content)
      if (!prompt) return
      ;(() =>
        setStore()({
          prompt,
          cursor: cursor - content.length,
          retry: undefined,
        }))()
    },
    removeContext(key: string) {
      setStore()("context", "items", (items: ComposerPersistedState["context"]["items"]) =>
        items.filter((item) => item.key !== key),
      )
      clearRetry()
    },
    addMention(
      mention: ComposerFilePart | ComposerAgentPart | ComposerSkillPart | ComposerSessionPart,
      range?: {
        start: number
        end: number
      },
    ) {
      const prompt = withOffsets(value().prompt)
      const length = promptLength(prompt)
      const end = range?.end ?? Math.min(value().cursor ?? length, length)
      const part = prompt.find(
        (
          item,
        ): item is Extract<
          ComposerPrompt[number],
          {
            type: "text"
          }
        > => item.type === "text" && end >= item.start && end <= item.end,
      )
      const index = part ? part.content.slice(0, end - part.start).lastIndexOf("@") : -1
      const start = range?.start ?? (part && index >= 0 ? part.start + index : end)
      setStore()("prompt", insertMention(prompt, start, end, mention))
      setStore()("cursor", start + mention.content.length + 1)
      clearRetry()
    },
    removeAttachment(id: string) {
      setStore()("prompt", (parts: ComposerPersistedState["prompt"]) =>
        parts.filter((part) => !isAttachment(part) || part.id !== id),
      )
      clearRetry()
    },
  }
}
function insertText(prompt: ComposerPrompt, cursor: number, content: string): ComposerPrompt {
  let position = 0
  let inserted = false
  const parts = prompt.flatMap<ComposerPrompt[number]>((part) => {
    if (isAttachment(part)) return [part]
    const start = position
    position += part.content.length
    if (inserted) return [part]
    if (part.type === "text" && cursor >= start && cursor <= position) {
      inserted = true
      const offset = cursor - start
      return [
        {
          ...part,
          content: part.content.slice(0, offset) + content + part.content.slice(offset),
        },
      ]
    }
    if (cursor > start) return [part]
    inserted = true
    return [
      {
        type: "text",
        content,
        start: 0,
        end: 0,
      },
      part,
    ]
  })
  if (!inserted)
    parts.push({
      type: "text",
      content,
      start: 0,
      end: 0,
    })
  return withOffsets(parts)
}
function removeTextBefore(prompt: ComposerPrompt, cursor: number, content: string): ComposerPrompt | undefined {
  const parts = withOffsets(prompt)
  const index = parts.findIndex((item) => item.type === "text" && cursor > item.start && cursor <= item.end)
  const part = parts[index]
  if (!part || isAttachment(part) || !part.content.slice(0, cursor - part.start).endsWith(content)) return
  const offset = cursor - part.start
  const next = {
    ...part,
    content: part.content.slice(0, offset - content.length) + part.content.slice(offset),
  }
  return withOffsets(parts.map((item, position) => (position === index ? next : item)))
}
function insertMention(
  prompt: ComposerPrompt,
  start: number,
  end: number,
  mention: ComposerFilePart | ComposerAgentPart | ComposerSkillPart | ComposerSessionPart,
): ComposerPrompt {
  let position = 0
  let inserted = false
  const parts = prompt.flatMap<ComposerPrompt[number]>((part) => {
    if (isAttachment(part)) return [part]
    const partStart = position
    position += part.content.length
    if (inserted) return [part]
    if (part.type === "text" && start >= partStart && end <= position) {
      inserted = true
      const before = part.content.slice(0, start - partStart)
      const after = part.content.slice(end - partStart)
      return [
        ...(before
          ? [
              {
                type: "text" as const,
                content: before,
                start: 0,
                end: 0,
              },
            ]
          : []),
        mention,
        {
          type: "text" as const,
          content: ` ${after}`,
          start: 0,
          end: 0,
        },
      ]
    }
    if (start !== end || start > partStart) return [part]
    inserted = true
    return [
      mention,
      {
        type: "text",
        content: " ",
        start: 0,
        end: 0,
      },
      part,
    ]
  })
  if (!inserted && start === end)
    parts.push(mention, {
      type: "text",
      content: " ",
      start: 0,
      end: 0,
    })
  return withOffsets(parts)
}
function withOffsets(prompt: ComposerPrompt): ComposerPrompt {
  let offset = 0
  return prompt.map((part) => {
    if (isAttachment(part)) return part
    const next = {
      ...part,
      start: offset,
      end: offset + part.content.length,
    }
    offset = next.end
    return next
  })
}
