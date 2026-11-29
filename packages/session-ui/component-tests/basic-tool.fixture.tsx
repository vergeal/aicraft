/** @jsxImportSource react */
import { createRoot } from "react-dom/client"
import { useState } from "react"
import { BasicTool } from "../src/components/basic-tool"

export { getCachedMarkdown } from "../src/components/markdown-cache"

/**
 * Mounts the tool disclosure fixture: a controlled label, a trigger title that counts its own renders, and a body that
 * counts its mounts. The counts are what the checks read: a streamed update must not rebuild the trigger, and a closed
 * tool must not mount its details.
 */
export function mountBasicTool() {
  const host = document.createElement("div")
  host.dataset.testid = "basic-tool-fixture"
  document.body.appendChild(host)
  createRoot(host).render(<Fixture />)
}

function Fixture() {
  const [label, setLabel] = useState("Initial title")
  const [titles, setTitles] = useState(0)
  const [details, setDetails] = useState(0)
  function Title() {
    // Count construction, including JSX created by unused trigger getter reads.
    setTitles((value) => value + 1)
    return <span title={label}>{label}</span>
  }
  function Details() {
    setDetails((value) => value + 1)
    return <p>Tool details</p>
  }
  return (
    <>
      <output data-testid="trigger-constructions">{titles}</output>
      <output data-testid="detail-mounts">{details}</output>
      <input
        aria-label="Trigger label"
        value={label}
        onChange={(event) => setLabel(event.currentTarget.value)}
      />
      <BasicTool icon="glasses" hasContent trigger={<Title />}>
        <Details />
      </BasicTool>
      <BasicTool
        icon="glasses"
        trigger={{
          title: label,
          subtitle: "Tool subtitle",
          args: ["path=src"],
        }}
      />
      <BasicTool icon="glasses" trigger={(open) => <span>Function: {open ? "open" : "closed"}</span>}>
        <p>Function details</p>
      </BasicTool>
    </>
  )
}
