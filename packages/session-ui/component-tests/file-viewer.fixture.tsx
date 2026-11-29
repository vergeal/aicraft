/** @jsxImportSource react */
import { createRoot } from "react-dom/client"
import { useSyncExternalStore } from "react"
import type { SelectedLineRange } from "@pierre/diffs"
import { File } from "../src/components/file"
import { normalize } from "../src/components/session-diff"

const source = (lines: number, revision = 0) =>
  Array.from(
    {
      length: lines,
    },
    (_, index) => `const value${index} = ${index % 10 === 0 ? index + revision : index}\n`,
  ).join("")

/**
 * The fixture's inputs. The Playwright page drives them from outside React, so they live in one small external store:
 * a change repaints the mounted viewer with its new props, which is what the in-place-update checks measure.
 */
const listeners = new Set<() => void>()
const inputs = {
  overflow: "wrap" as "wrap" | "scroll",
  contents: "",
  selected: null as SelectedLineRange | null,
  commented: [] as SelectedLineRange[],
}
const publish = () => {
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const snapshot = () => inputs

let first: Element | null = null

export const controls = {
  setOverflow: (value: "wrap" | "scroll") => {
    inputs.overflow = value
    publish()
  },
  setSelected: (value: SelectedLineRange | null) => {
    inputs.selected = value
    publish()
  },
  setCommented: (value: SelectedLineRange[]) => {
    inputs.commented = value
    publish()
  },
  append: (line: string) => {
    inputs.contents += line
    publish()
  },
  // Keep the first Pierre host so a later check can tell an in-place update from a rebuild.
  keepHost: () => (first = document.querySelector("[data-testid='file-viewer-fixture'] diffs-container")),
  sameHost: () =>
    first !== null && first === document.querySelector("[data-testid='file-viewer-fixture'] diffs-container"),
}

function host() {
  const element = document.createElement("div")
  element.dataset.testid = "file-viewer-fixture"
  element.style.cssText =
    "position: fixed; inset: 0 auto auto 0; z-index: 1; width: 800px; height: 400px; overflow: auto"
  document.body.appendChild(element)
  return element
}

function useInputs() {
  return useSyncExternalStore(subscribe, snapshot)
}

export function mountTextViewer(lines: number) {
  inputs.contents = source(lines)
  const root = createRoot(host())
  root.render(<TextFixture />)
}

function TextFixture() {
  const state = useInputs()
  return (
    <File
      mode="text"
      file={{
        name: "a.ts",
        contents: state.contents,
      }}
      overflow={state.overflow}
      enableLineSelection
      selectedLines={state.selected}
      commentedLines={state.commented}
    />
  )
}

export function mountDiffViewer(lines: number) {
  const view = normalize({
    file: "a.ts",
    before: source(lines),
    after: source(lines, 1),
    additions: 0,
    deletions: 0,
  })
  const root = createRoot(host())
  root.render(<DiffFixture fileDiff={view.fileDiff} />)
}

function DiffFixture(props: { fileDiff: ReturnType<typeof normalize>["fileDiff"] }) {
  const state = useInputs()
  return (
    <File
      mode="diff"
      fileDiff={props.fileDiff}
      diffStyle="unified"
      expandUnchanged
      enableLineSelection
      selectedLines={state.selected}
    />
  )
}
