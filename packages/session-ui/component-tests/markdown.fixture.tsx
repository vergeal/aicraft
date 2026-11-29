/** @jsxImportSource react */
import { createRoot } from "react-dom/client"
import { useState } from "react"
import { DialogProvider } from "@aicraft/ui/context/dialog"
import { I18nProvider, useI18n } from "@aicraft/ui/context/i18n"
import { Markdown } from "../src/components/markdown"
import { preloadMarkdown } from "../src/components/markdown-cache"
import { MarkdownProvider, type MarkdownLocalFileExists } from "../src/context/markdown"
import { Aicraft } from "@aicraft/client/promise"
import { readLocalImage } from "../../app/src/runtime/server/image"
export {
  getCachedMarkdown,
  renderCachedMarkdown,
  sanitizeMarkdown,
  touchCachedMarkdown,
} from "../src/components/markdown-cache"
export { renderMermaidSvg } from "../src/components/markdown-mermaid"
export { MarkdownWorkerDisposedError } from "../src/components/markdown-worker"
export { preloadMarkdown }

// Inline code naming one of these is a file link; any other path stays plain code.
const existingFiles = new Set(["src/file.ts", "new/file.ts"])
export async function mountMarkdown(options: {
  text: string
  streaming?: boolean
  cached?: boolean
  images?: boolean
  synchronousFiles?: boolean
  localFileExists?: MarkdownLocalFileExists
}) {
  if (options.cached) await preloadMarkdown(options.text, "markdown-test")
  const host = document.createElement("div")
  host.dataset.testid = "markdown-fixture"
  document.body.appendChild(host)
  const api = Aicraft.make({
    baseUrl: location.origin,
    headers: {
      Authorization: `Basic ${btoa("aicraft:fixture")}`,
    },
  })
  createRoot(host).render(<MarkdownFixture options={options} api={api} />)


  // Capture before Promise callbacks run: eventual assertions cannot catch a flash on insertion.
  return Array.from(host.querySelectorAll<HTMLElement>(":not(pre) > code"), (node) => ({
    text: node.textContent,
    kind: node.dataset.inlineCodeKind ?? null,
  }))
}

function MarkdownFixture(props: {
  options: {
    text: string
    streaming?: boolean
    cached?: boolean
    images?: boolean
    synchronousFiles?: boolean
    localFileExists?: MarkdownLocalFileExists
  }
  api: ReturnType<typeof Aicraft.make>
}) {
  const options = props.options
  const api = props.api
  const [text, setText] = useState(options.text)
  const [streaming, setStreaming] = useState(options.streaming ?? false)
  const [visible, setVisible] = useState(true)
  const [german, setGerman] = useState(false)
  const english = useI18n()
  return (
    <DialogProvider>
      <textarea aria-label="Markdown text" value={text} onChange={(event) => setText(event.currentTarget.value)} />
      <input
        aria-label="Streaming"
        type="checkbox"
        checked={streaming}
        onChange={(event) => setStreaming(event.currentTarget.checked)}
      />
      <input
        aria-label="German"
        type="checkbox"
        checked={german}
        onChange={(event) => setGerman(event.currentTarget.checked)}
      />
      <button onClick={() => setVisible((value) => !value)}>Toggle Markdown</button>
      <I18nProvider
        value={{
          locale: () => (german ? "de" : "en"),
          t: (key, params) => (german && key === "ui.message.copy" ? "Kopieren" : english.t(key, params)),
          plural: english.plural,
          pluralForm: english.pluralForm,
        }}
      >
        <MarkdownProvider
          readImage={(path, signal) =>
            options.images ? readLocalImage(api, "C:/project", path, signal) : Promise.resolve(undefined)
          }
          localFileExists={(path) =>
            options.localFileExists?.(path) ??
            (options.synchronousFiles ? existingFiles.has(path) : Promise.resolve(existingFiles.has(path)))
          }
        >
          {visible ? (
            <Markdown
              text={text}
              streaming={streaming}
              cacheKey={options.cached ? "markdown-test" : undefined}
              deferUntilReady
            />
          ) : null}
        </MarkdownProvider>
      </I18nProvider>
    </DialogProvider>
  )
}
