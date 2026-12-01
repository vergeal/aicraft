import { Tooltip } from "./tooltip"
import { Keybind } from "@aicraft/ui/keybind"

const docs = `### Overview
Floating tooltip built on Radix's tooltip primitive.

### API
- \`value\`: Content rendered inside the floating tooltip.
- \`children\`: The trigger element that activates the tooltip on hover/focus.
- \`placement\`: Placement string (e.g. "top", "bottom", "left", "right", or a \`-start\`/\`-end\` variant).
- \`appearance\`: \`compact\` (default), \`standard\`, or \`large\`.
- \`inactive\`: When true, renders only the trigger without tooltip behavior.
- \`forceOpen\`: Forces the tooltip to stay open; it wins over the tooltip's own pointer and focus handling.
- \`open\` / \`onOpenChange\`: Control the bubble, and outrank \`forceOpen\` only when \`forceOpen\` is absent.
- Inherits Radix Tooltip root props.
`

export default {
  title: "UI/Tooltip",
  id: "ui-tooltip",
  component: Tooltip,
  tags: ["autodocs"],
  parameters: {
    frameHeight: "300px",
    frameBackground: "#fff",
    docs: {
      description: {
        component: docs,
      },
    },
  },
}

export const Simple = {
  render: () => (
    <div style={{ padding: "80px", display: "flex", "justify-content": "center" }}>
      <Tooltip value="Tooltip Text">
        <span>Hover me</span>
      </Tooltip>
    </div>
  ),
}

export const Appearances = {
  render: () => (
    <div style={{ padding: "80px", display: "flex", gap: "32px", "justify-content": "center" }}>
      <Tooltip appearance="standard" value="Standard tooltip">
        <span>Standard</span>
      </Tooltip>
      <Tooltip appearance="compact" value="Compact tooltip">
        <span>Compact</span>
      </Tooltip>
      <Tooltip appearance="large" value="Large tooltip">
        <span>Large</span>
      </Tooltip>
    </div>
  ),
}

export const WithKeybind = {
  render: () => (
    <div style={{ padding: "80px", display: "flex", "justify-content": "center" }}>
      <Tooltip
        value={
          <>
            Tooltip Text
            <Keybind keys={["⌘", "⌘"]} variant="neutral" />
          </>
        }
      >
        <span>Hover me</span>
      </Tooltip>
    </div>
  ),
}

export const Path = {
  render: () => (
    <div style={{ padding: "80px", display: "flex", "justify-content": "center" }}>
      <Tooltip
        value={
          <>
            Components <span style={{ color: "var(--text-text-faint)" }}>/</span> Tooltip
          </>
        }
      >
        <span>Hover me</span>
      </Tooltip>
    </div>
  ),
}

export const TitleDescription = {
  render: () => (
    <div style={{ padding: "80px", display: "flex", "justify-content": "center" }}>
      <Tooltip
        value={
          <>
            <span>Title</span>
            <span style={{ color: "var(--text-text-faint)" }}>·</span>
            <span style={{ color: "var(--text-text-faint)" }}>Description</span>
          </>
        }
      >
        <span>Hover me</span>
      </Tooltip>
    </div>
  ),
}
