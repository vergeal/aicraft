/** @jsxImportSource react */
import { createRoot } from "react-dom/client"

type MarkdownNode =
  | {
      key: string
      type: "element"
      tag: string
      attributes: Record<string, string>
      children: MarkdownNode[]
      animate?: true
    }
  | {
      key: string
      type: "text"
      text: string
      animate?: true
    }
  | {
      key: string
      type: "word"
      text: string
      animate?: true
    }

/**
 * Renders parsed markdown into `root`, keeping every already-mounted node and its DOM identity across updates.
 *
 * The streamed path depends on that identity: a paragraph's text node is mutated in place so a delta lands as
 * `characterData`, and the browser never sees the paragraph replaced. React would otherwise re-create a text node
 * whenever its children array changed, which is why each node is mounted into its own root keyed by path.
 */
export function createMarkdownRenderer(root: HTMLDivElement, source: ParentNode) {
  const nodes = parseMarkdownNodes(source, false, false)
  const mounted = new Map<string, { container: HTMLElement; root: ReturnType<typeof createRoot>; node: MarkdownNode }>()
  let animate = false

  const mount = (node: MarkdownNode, parent: Node, index: number) => {
    if (node.type === "text") {
      // A plain text node is a DOM text node, not an element, so it sits directly in its parent; the effect writes it.
      const text = document.createTextNode(node.text)
      parent.insertBefore(text, parent.childNodes[index] ?? null)
      return
    }
    const container = document.createElement(node.type === "element" ? node.tag : "span")
    if (node.type === "element") {
      for (const [name, value] of Object.entries(node.attributes)) container.setAttribute(name, value)
      if (animate && node.animate) container.setAttribute("data-markdown-enter", "")
    }
    parent.insertBefore(container, parent.childNodes[index] ?? null)
    const reactRoot = createRoot(container)
    mounted.set(node.key, { container, root: reactRoot, node })
    if (node.type === "element") {
      reactRoot.render(null)
      node.children.forEach((child, position) => mount(child, container, position))
      return
    }
    reactRoot.render(<span data-markdown-word="">{node.text}</span>)
  }

  nodes.forEach((node, index) => mount(node, root, index))

  return {
    update(next: ParentNode, nextAnimate = true) {
      animate = nextAnimate
      const parsed = parseMarkdownNodes(next, false, nextAnimate)
      // The live parser heals (an unclosed bold closes, a table gains columns), so the shape under one key can change.
      // Rebuilding when it does is cheaper than guessing which nodes to move, and the streamed prefix is what matters.
      if (!sameShape(nodes, parsed)) {
        for (const { container } of mounted.values()) container.remove()
        mounted.clear()
        nodes.length = 0
        nodes.push(...parsed)
        parsed.forEach((node, index) => mount(node, root, index))
        return
      }
      // An unchanged shape keeps every host in place: only a text node's content can change under one key.
      const sync = (previous: MarkdownNode[], fresh: MarkdownNode[]) => {
        for (let index = 0; index < fresh.length; index++) {
          const old = previous[index]
          const node = fresh[index]
          if (!old || !node) continue
          if (old.type === "text" && node.type === "text") {
            const entry = mounted.get(old.key)
            if (entry) entry.container.textContent = node.text
            continue
          }
          if (old.type === "element" && node.type === "element") {
            const entry = mounted.get(old.key)
            if (entry)
              entry.root.render(
                <>
                  {node.children.map((child) =>
                    child.type === "element" ? null : child.type === "word" ? (
                      <span key={child.key} data-markdown-word="">
                        {child.text}
                      </span>
                    ) : null,
                  )}
                </>,
              )
            sync(old.children, node.children)
          }
        }
      }
      sync(nodes, parsed)
      nodes.length = 0
      nodes.push(...parsed)
    },
    dispose() {
      for (const { root: reactRoot } of mounted.values()) reactRoot.unmount()
      mounted.clear()
      root.replaceChildren()
    },
  }
}

function sameShape(previous: readonly MarkdownNode[], next: readonly MarkdownNode[]): boolean {
  if (previous.length !== next.length) return false
  return previous.every((node, index): boolean => {
    const other = next[index]!
    if (node.key !== other.key) return false
    if (node.type !== other.type) return false
    if (node.type === "text" || other.type === "text") return node.type === other.type
    if (node.type === "element" && other.type === "element") {
      if (node.tag !== other.tag) return false
      return sameShape(node.children, other.children)
    }
    return true
  })
}

export function parseMarkdownNodes(source: ParentNode, words: boolean, animate = false) {
  return Array.from(source.childNodes).flatMap((node, index) => parseNode(node, `${index}`, words, animate))
}

function parseNode(node: Node, key: string, words: boolean, animate: boolean, inlineCode = false): MarkdownNode[] {
  if (node instanceof Text) {
    // A live update parses ordinary text as one node, so its reconcile lands as characterData on the text node the
    // paragraph already holds instead of mounting a span per streamed word. The first render still splits words for
    // the fade-in, and inline code keeps per-character spans.
    if (!words && !inlineCode)
      return [
        {
          key: `t${key}`,
          type: "text",
          text: node.data,
        },
      ]
    return (inlineCode ? Array.from(node.data) : node.data.split(/(\s+)/)).flatMap((text, index): MarkdownNode[] => {
      if (!text) return []
      if (/^\s+$/.test(text))
        return [
          {
            key: `t${key}:${index}`,
            type: "text",
            text,
          },
        ]
      const word: Extract<
        MarkdownNode,
        {
          type: "word"
        }
      > = {
        key: `${key}:${index}`,
        type: "word",
        text,
      }
      if (animate) word.animate = true
      return [word]
    })
  }
  if (!(node instanceof Element)) return []
  const code = node.tagName === "CODE" && node.parentElement?.tagName !== "PRE"
  const element: Extract<
    MarkdownNode,
    {
      type: "element"
    }
  > = {
    key,
    type: "element",
    tag: node.tagName.toLowerCase(),
    attributes: Object.fromEntries(Array.from(node.attributes).map((attribute) => [attribute.name, attribute.value])),
    children: Array.from(node.childNodes).flatMap((child, index) =>
      parseNode(child, `${key}.${index}`, words, animate, inlineCode || code),
    ),
  }
  if (words && animate && code) element.animate = true
  return [element]
}
