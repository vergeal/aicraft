/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { createRoot } from "react-dom/client"
import { JSX, ReactNode, useEffect, useRef } from "react"
import { PluginContext } from "@aicraft/aix/gui/host"
import { Component, ErrorBoundary, ParentProps } from "@aicraft/ui/react"
import {
  MarkdownProvider,
  useMarkdown,
  type MarkdownCodeAction,
  type MarkdownCodeBlock,
  type MarkdownCodeBlocks,
} from "@aicraft/session-ui/context/markdown"
import { SourcesProvider } from "@aicraft/session-ui/context/sources"
import { sourcesExperiment } from "@aicraft/session-ui/sources/experiment"
import { useTheme } from "@aicraft/ui/theme/context"
import type { DesktopTheme } from "@aicraft/ui/theme/types"
import { CodeBlock, CodeBlockAction, Style, Theme, type CodeBlockProps, type MountedSession } from "@aicraft/aix/gui"
import { BuiltinSlot, type BuiltinSlotMap } from "@aicraft/aix/gui/builtin"
import { usePluginHost, usePluginItems, type Item } from "./host"
import { createLinkCheck } from "./link-check"

/**
 * Renders one plugin contribution with its context and error isolation: a contribution that throws records the
 * error and renders nothing, then runs `failed`, and the rest of the window keeps working. Contributions render on
 * timeline rows only as code block content, for a block whose language a plugin claimed, once it is complete; the
 * session header slot is per timeline.
 */
export function Contribution(props: { plugin: string; failed?: () => void; children: () => ReactNode }) {
  const host = usePluginHost()
  const context = host.context(props.plugin)
  if (!context) return null
  return (
    <ErrorBoundary
      fallback={(error) => (
        <ContributionFailure host={host} plugin={props.plugin} error={error} onFailed={props.failed} />
      )}
    >
      <PluginContext.Provider value={context}>{props.children()}</PluginContext.Provider>
    </ErrorBoundary>
  )
}

/** Reports a contribution that threw: the plugin records it, and renders nothing in its place. */
function ContributionFailure(props: {
  host: ReturnType<typeof usePluginHost>
  plugin: string
  error: unknown
  onFailed?: () => void
}) {
  useEffect(() => {
    props.host.fail(props.plugin, props.error)
    props.onFailed?.()
  }, [props.host, props.plugin, props.error, props.onFailed])
  return null
}
export function PluginSlot<At extends keyof BuiltinSlotMap>(props: {
  at: At
  input: BuiltinSlotMap[At]
  fallback?: ReactNode
}) {
  // 订阅注册表：槽位贡献随插件激活才出现，冻结首轮会让窗口底部等槽位永远为空。
  const items = usePluginItems(BuiltinSlot)
    .filter((item) => item.value.at === props.at)
    .toSorted((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0))
  return items.map((item) => (
    <Contribution key={item.key} plugin={item.plugin}>
      {() =>
        // SAFETY: items are filtered to `at === props.at`, and a slot's render takes that slot's input.
        (item.value.render as (input: BuiltinSlotMap[At]) => JSX.Element)(props.input)
      }
    </Contribution>
  ))
}
export function PluginStyles() {
  // 订阅注册表：样式随插件激活才贡献，读一次快照会让首次渲染之后的样式全部丢失。
  return createPortal(
    usePluginItems(Style).map((item) => <style key={item.key} data-plugin={item.plugin}>{item.value}</style>),
    document.head,
  )
}

/**
 * Lists each contributed theme in the theme picker, keyed by plugin, while it is contributed. Once every plugin the
 * window runs has settled (`loaded`: the plugin list has arrived), a selected theme no plugin contributed is not
 * coming, and the theme provider shows the default theme.
 */
export function PluginThemes(props: { loaded: () => boolean }) {
  const host = usePluginHost()
  const theme = useTheme()
  // 渲染期求值：插件列表、host.ready 与各插件状态都在首轮之后才稳定，冻结首轮会让主题永远等不到 settle。
  const settled =
    props.loaded() &&
    host.ready &&
    host.definitions().every((definition) => {
      if (!definition.windowEntry) return true
      const status = host.status(definition.id)
      return status === "active" || status === "failed" || status === "disabled"
    })

  // Hands the settled plugin set to the theme provider, outside the plugin host.
  useEffect(() => {
    if (settled) theme.settle()
  }, [settled])
  // 订阅注册表：主题随插件激活才贡献；每个主题交给自己的组件注册，hook 不能写在 map 回调里。
  return usePluginItems(Theme).map((item) => <PluginTheme key={`${item.plugin}:${item.value.id}`} item={item} />)
}

/**
 * One contributed theme, listed while its plugin provides it. The cast is the SAFETY note the map used to carry: an SDK
 * theme has the bundled themes' shape with colors typed as plain strings, and the resolver parses any string without
 * throwing (a malformed color resolves to black), so the narrower color types add nothing.
 */
function PluginTheme(props: { item: Item<Theme> }) {
  const theme = useTheme()
  useEffect(() => {
    return theme.registerTheme({
      ...props.item.value,
      id: `${props.item.plugin}:${props.item.value.id}`,
    } as DesktopTheme)
  }, [props.item])
  return null
}

/**
 * Routes local markdown links in the session to plugin LinkHandler contributions, keeping image loading, and hands
 * fenced code blocks to plugin CodeBlock and CodeBlockAction contributions. A turn's sources chip opens its turn
 * through the Sources plugin's handler.
 */
export function PluginLinks(
  props: ParentProps<{
    session: MountedSession
    active?: boolean
  }>,
) {
  const host = usePluginHost()
  const markdown = useMarkdown()

  // Checks untracked: markdown calls this inside its render effect, which must not follow the routed session.
  const localFileExists = createLinkCheck(
    () => props.active !== false,
    (href) =>
      host.links.exists({
        href,
        session: props.session,
      }),
  )
  // 组件类型必须在渲染之间保持同一个引用：React 以类型身份决定卸载还是复用。每次渲染新建一个组件函数，
  // `<Links>` 的类型就会变，它的整棵子树（也就是整个会话页）被卸载重挂，其 effect 每秒重跑一次。
  // 闭包里读 ref 的最新值，类型本身只建一次。
  const latest = useRef({ session: props.session, host, markdown, localFileExists })
  latest.current = { session: props.session, host, markdown, localFileExists }
  const LinksRef = useRef<Component<ParentProps<{ codeBlocks: MarkdownCodeBlocks | false }>> | null>(null)
  LinksRef.current ??= (inner) => (
    <MarkdownProvider
      readImage={latest.current.markdown?.readImage}
      openLocalFile={(href, alternate) =>
        void latest.current.host.links.open({
          href,
          alternate,
          session: latest.current.session,
        })
      }
      localFileExists={latest.current.localFileExists}
      codeBlocks={inner.codeBlocks}
    >
      {inner.children}
    </MarkdownProvider>
  )
  const Links = LinksRef.current
  const codeBlocks = createCodeBlocks(() => props.session, Links)
  return (
    <Links codeBlocks={codeBlocks}>
      <SourcesProvider
        enabled={sourcesExperiment.enabled}
        icons={sourcesExperiment.icons}
        onOpen={(from) =>
          void host.links.open({
            href: from,
            origin: "sources",
            session: props.session,
          })
        }
      >
        {props.children}
      </SourcesProvider>
    </Links>
  )
}

/**
 * The `CodeBlock` renderers and `CodeBlockAction` buttons for the session's Markdown, by language. Markdown asks only
 * for complete blocks of a listed language. Content renders inside `Provider` with code block content off, under the
 * plugin's error isolation: a render that throws or declines shows the code again.
 */
function createCodeBlocks(
  session: () => MountedSession,
  Provider: Component<
    ParentProps<{
      codeBlocks: MarkdownCodeBlocks | false
    }>
  >,
): MarkdownCodeBlocks {
  // 订阅两个注册表：代码块贡献随插件激活才注册，读快照会让 markdown 永远不交给插件的渲染器。
  const codeBlockItems = usePluginItems(CodeBlock)
  const actionItems = usePluginItems(CodeBlockAction)
  const wrapped = new WeakMap<Item<CodeBlockAction>, MarkdownCodeAction>()

  // The renderer each language goes to and the action buttons, rebuilt on every render from the subscribed items.
  const current = (() => {
    const renderers = new Map<string, Item<CodeBlock>>()
    codeBlockItems.forEach((item) =>
      item.value.languages.forEach((language) => {
        const key = language.toLowerCase()
        if (!renderers.has(key)) renderers.set(key, item)
      }),
    )
    const actions = actionItems.toSorted((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0))
    return {
      renderers,
      items: actions,
      render: new Set(renderers.keys()),
      actions: new Set(actions.flatMap((item) => item.value.languages.map((language) => language.toLowerCase()))),
    }
  })()
  const input = (block: MarkdownCodeBlock): CodeBlockProps => ({
    code: block.code,
    language: block.language,
    get session() {
      return session()
    },
  })
  const action = (item: Item<CodeBlockAction>) => {
    const known = wrapped.get(item)
    if (known) return known

    // Getters, so a title read from the locale follows it.
    const next: MarkdownCodeAction = {
      get icon() {
        return item.value.icon
      },
      get title() {
        return item.value.title
      },
      run: (block) =>
        void Promise.try(() => item.value.run(input(block))).catch((cause: unknown) =>
          console.error(`[plugin] ${item.plugin}`, cause),
        ),
    }
    wrapped.set(item, next)
    return next
  }
  return {
    current: () => current,
    render(target, block, fallback) {
      const item = current.renderers.get(block.language)
      if (!item) return
      const root = createRoot(target)
      root.render(
        <Provider codeBlocks={false}>
          <Contribution plugin={item.plugin} failed={fallback}>
            {() => {
              const view = item.value.render(input(block))

              // Declined: markdown shows the code again once this render returns.
              if (view === undefined || view === null) queueMicrotask(fallback)
              return view
            }}
          </Contribution>
        </Provider>,
      )
      return () => root.unmount()
    },
    actions: (language) =>
      current.items.filter((item) => item.value.languages.some((name) => name.toLowerCase() === language)).map(action),
  }
}
