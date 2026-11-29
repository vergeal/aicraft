/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { createRoot } from "react-dom/client"
import { JSX, ReactNode, useEffect, useMemo } from "react"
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
import { usePluginHost, type Item } from "./host"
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
  fallback?: JSX.Element
}) {
  const host = usePluginHost()
  const items = useMemo(
    () =>
      host
        .items(BuiltinSlot)
        .filter((item) => item.value.at === props.at)
        .toSorted((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0)),
    [],
  )
  return items.map((item) => (
    <Contribution plugin={item.plugin}>
      {() =>
        // SAFETY: items are filtered to `at === props.at`, and a slot's render takes that slot's input.
        (item.value.render as (input: BuiltinSlotMap[At]) => JSX.Element)(props.input)
      }
    </Contribution>
  ))
}
export function PluginStyles() {
  const host = usePluginHost()
  return createPortal(
    host.items(Style).map((item) => <style data-plugin={item.plugin}>{item.value}</style>),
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
  const settled = useMemo(
    () =>
      props.loaded() &&
      host.ready &&
      host.definitions().every((definition) => {
        if (!definition.windowEntry) return true
        const status = host.status(definition.id)
        return status === "active" || status === "failed" || status === "disabled"
      }),
    [],
  )

  // Hands the settled plugin set to the theme provider, outside the plugin host.
  useEffect(() => {
    if (settled) theme.settle()
  }, [settled])
  return host.items(Theme).map((item) => {
    // SAFETY: an SDK theme has the bundled themes' shape with colors typed as plain strings; the resolver parses
    // any string without throwing (a malformed color resolves to black), so the narrower color types add nothing.
    useEffect(() => {
      return theme.registerTheme({
        ...item.value,
        id: `${item.plugin}:${item.value.id}`,
      } as DesktopTheme)
    }, [])
    return null
  })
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
  const Links = (
    inner: ParentProps<{
      codeBlocks: MarkdownCodeBlocks | false
    }>,
  ) => (
    <MarkdownProvider
      readImage={markdown?.readImage}
      openLocalFile={(href, alternate) =>
        void host.links.open({
          href,
          alternate,
          session: props.session,
        })
      }
      localFileExists={localFileExists}
      codeBlocks={inner.codeBlocks}
    >
      {inner.children}
    </MarkdownProvider>
  )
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
      codeBlocks: false
    }>
  >,
): MarkdownCodeBlocks {
  const host = usePluginHost()
  const wrapped = new WeakMap<Item<CodeBlockAction>, MarkdownCodeAction>()

  // The renderer each language goes to and the action buttons; a new value only when one of them changes, so markdown
  // decorates its blocks again only then.
  const current = useMemo(() => {
    const renderers = new Map<string, Item<CodeBlock>>()
    host.items(CodeBlock).forEach((item) =>
      item.value.languages.forEach((language) => {
        const key = language.toLowerCase()
        if (!renderers.has(key)) renderers.set(key, item)
      }),
    )
    const actions = host.items(CodeBlockAction).toSorted((a, b) => (a.value.order ?? 0) - (b.value.order ?? 0))
    return {
      renderers,
      items: actions,
      render: new Set(renderers.keys()),
      actions: new Set(actions.flatMap((item) => item.value.languages.map((language) => language.toLowerCase()))),
    }
  }, [])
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
