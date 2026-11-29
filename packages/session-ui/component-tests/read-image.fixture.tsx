/** @jsxImportSource react */
import { useMemo, useState } from "react"
import { createRoot } from "react-dom/client"
import { DialogProvider } from "@aicraft/ui/context/dialog"
import { Aicraft } from "@aicraft/client/promise"
import { readLocalImage } from "../../app/src/runtime/server/image"
import { MarkdownProvider } from "../src/context/markdown"
import { CurrentSessionProviders } from "../src/storybook/current-session-story"
import { storyDocument, storyTool } from "../src/storybook/current-session-scenarios"
import { CurrentContextToolGroup, ToolDisplay } from "../src/tools/tool-renderer"

export function mountReadImage(options: { path: string; grouped: boolean; running?: boolean }) {
  const host = document.createElement("div")
  host.dataset.testid = "read-image-fixture"
  document.body.appendChild(host)
  const api = Aicraft.make({
    baseUrl: location.origin,
    headers: {
      Authorization: `Basic ${btoa("aicraft:fixture")}`,
    },
  })
  createRoot(host).render(<ReadImageFixture options={options} api={api} />)
}

function ReadImageFixture(props: {
  options: { path: string; grouped: boolean; running?: boolean }
  api: ReturnType<typeof Aicraft.make>
}) {
  const options = props.options
  const [open, setOpen] = useState(true)
  const [visible, setVisible] = useState(true)
  const [running, setRunning] = useState(!!options.running)
  const [appended, setAppended] = useState(false)
  const status = running ? "running" : "completed"
  const tools = useMemo(
    () => [
      storyTool("read_image", "read", status, {
        path: options.path,
      }),
      storyTool("read_text", "read", "completed", {
        path: "src/example.ts",
        limit: 20,
      }),
      ...(appended
        ? [
            storyTool("read_next", "read", "completed", {
              path: "src/next.ts",
            }),
          ]
        : []),
    ],
    [options.path, status, appended],
  )
  return (
    <DialogProvider>
      <section style={{ maxWidth: "720px", padding: "24px" }}>
        <button onClick={() => setRunning(false)}>Finish read</button>
        <button onClick={() => setAppended(true)}>Append read</button>
        <button onClick={() => setVisible(false)}>Unmount tools</button>
        <MarkdownProvider readImage={(path, signal) => readLocalImage(props.api, "C:/project", path, signal)}>
          <CurrentSessionProviders document={storyDocument(tools)}>
            <>{visible
              ? options.grouped
                ? <CurrentContextToolGroup parts={tools} busy={running} open={open} onOpenChange={setOpen} />
                : (
                  <ToolDisplay
                    id="read_image"
                    tool="read"
                    input={{
                      path: options.path,
                    }}
                    metadata={{}}
                    status={status}
                  />
                )
              : null}</>
          </CurrentSessionProviders>
        </MarkdownProvider>
      </section>
    </DialogProvider>
  )
}
