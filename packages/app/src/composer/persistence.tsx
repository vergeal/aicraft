/** @jsxImportSource react */
import { base64Encode } from "@aicraft/util/encode"
import { createSimpleContext } from "@aicraft/ui/context"
import { useParams, useSearchParams } from "react-router"
import { useEffect, useMemo } from "react"
import { usePlatform } from "@/runtime/platform/platform"
import { requireServerKey } from "@/shell/routes/session"
import { ServerConnection } from "@/runtime/server/registry"
import { useServerSDK } from "@/runtime/server/client"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useTabs, type Tab } from "@/shell/tabs/tabs"
import type { ServerScope } from "@/runtime/server/scope"
import {
  createComposerReady,
  createComposerState,
  type ContextItem,
  type Prompt,
  type PromptModel,
  type PromptScope,
  type ComposerState,
} from "./state"
export type { ComposerState } from "./state"
const WORKSPACE_KEY = "__workspace__"
const MAX_PROMPT_SESSIONS = 20
export function selectPromptTab(tabs: Tab[], scope: PromptScope, server: ServerConnection.Key) {
  if ("draftID" in scope) return tabs.find((tab) => tab.type === "draft" && tab.draftID === scope.draftID)
  if (!scope.id) return
  return (
    tabs.find((tab) => tab.type === "session" && tab.server === server && tab.sessionId === scope.id) ??
    ({
      type: "session",
      server,
      sessionId: scope.id,
    } satisfies Tab)
  )
}
function scopeKey(scope: PromptScope) {
  if ("draftID" in scope) return `draft:${scope.draftID}`
  return `${scope.dir}:${scope.id ?? WORKSPACE_KEY}`
}
type ComposerCacheEntry = {
  value: ComposerState
  dispose: VoidFunction
}
export const createTabComposerState = (
  tabs: ReturnType<typeof useTabs>,
  tab: Tab,
  ...args: Parameters<typeof createComposerState>
): ComposerState => tabs.state<ComposerState>(tab, "prompt", () => createComposerState(...args))
export const { use: useComposerState, provider: ComposerPersistenceProvider } = createSimpleContext({
  name: "ComposerState",
  gate: false,
  init: () => {
    const params = useParams<{
      serverKey?: string
      id?: string
    }>()
    const sdk = useWorkspaceLocation()
    const [search] = useSearchParams()
    const serverSDK = useServerSDK()
    const platform = usePlatform()
    const tabs = useTabs()
    const cache = new Map<string, ComposerCacheEntry>()
    const disposeAll = () => {
      for (const entry of cache.values()) entry.dispose()
      cache.clear()
    }
    useEffect(() => {
      return disposeAll
    }, [])
    const prune = () => {
      while (cache.size > MAX_PROMPT_SESSIONS) {
        const first = cache.keys().next().value
        if (!first) return
        const entry = cache.get(first)
        entry?.dispose()
        cache.delete(first)
      }
    }
    const serverKey = () =>
      params.serverKey ? requireServerKey(params.serverKey) : ServerConnection.key(serverSDK.server)
    const scope = (): PromptScope =>
      search.get("draftId")
        ? {
            draftID: search.get("draftId") as string,
          }
        : {
            dir: base64Encode(sdk().directory),
            id: params.id,
          }
    const load = (
      scope: PromptScope,
      target?: {
        server?: ServerConnection.Key
        scope: ServerScope
      },
    ): ComposerState => {
      const current = selectPromptTab(tabs.store, scope, target?.server ?? serverKey())
      if (current)
        return createTabComposerState(tabs, current, target?.scope ?? serverSDK.scope, scope, {
          platform,
        })
      const key = target ? `${target.scope}:${scopeKey(scope)}` : scopeKey(scope)
      const existing = cache.get(key)
      if (existing) {
        cache.delete(key)
        cache.set(key, existing)
        return existing.value
      }
      // A composer's draft outlives the components that show it, so the cache owns it and only the route's
      // unmount releases what is left.
      const entry = {
        value: createComposerState(target?.scope ?? serverSDK.scope, scope, {
          platform,
        }),
        dispose: () => {},
      }
      cache.set(key, entry)
      prune()
      return entry.value
    }
    // 同一个 Provider 内路由参数会变（Home 里换草稿、会话间跳转），scope 的稳定键一变就得换用对应的
    // 草稿；冻结首帧会让所有路由共用第一个草稿。
    const scopeValue = scope()
    const session = useMemo<ComposerState>(() => load(scopeValue), [scopeKey(scopeValue)])
    const pick = (
      scope?: PromptScope,
      target?: {
        server?: ServerConnection.Key
        scope: ServerScope
      },
    ) => (scope ? load(scope, target) : session)
    // The composer value is resolved once per route; the readiness reader still takes an accessor.
    const ready = createComposerReady(() => session)
    // The composer reads its draft synchronously; readiness is reported separately so a caller can wait for the
    // stored value without suspending the tree that holds the editor.
    const withSuspense =
      <T,>(cb: () => T): (() => T) =>
      () =>
        cb()
    return {
      ready,
      capture: (
        scope?: PromptScope,
        target?: {
          server?: ServerConnection.Key
          scope: ServerScope
        },
      ) => pick(scope, target).capture(),
      current: withSuspense(() => session.current()),
      cursor: withSuspense(() => session.cursor()),
      model: {
        current: withSuspense(() => session.model.current()),
        set: (model: PromptModel | undefined) => session.model.set(model),
      },
      context: {
        items: withSuspense(() => session.context.items()),
        add: (item: ContextItem) => session.context.add(item),
        remove: (key: string) => session.context.remove(key),
        removeComment: (commentID: string) => session.context.removeComment(commentID),
        updateComment: (
          commentID: string,
          next: {
            readonly comment?: string
            readonly preview?: string
          },
        ) => session.context.updateComment(commentID, next),
        replaceComments: (items: ContextItem[]) => session.context.replaceComments(items),
      },
      set: (prompt: Prompt, cursorPosition?: number, scope?: PromptScope) => pick(scope).set(prompt, cursorPosition),
      reset: (scope?: PromptScope) => pick(scope).reset(),
    }
  },
})
