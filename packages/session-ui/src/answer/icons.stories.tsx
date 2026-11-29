/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import type { IconName } from "@aicraft/ui/icons/catalog"
const NAMES: readonly IconName[] = [
  "answer-thinking",
  "answer-console",
  "answer-read",
  "answer-edit",
  "answer-search",
  "answer-list",
  "answer-browse",
  "answer-web-search",
  "answer-subagent",
  "answer-skill",
  "answer-tool",
  "answer-context",
  "answer-analysis",
  "answer-running",
  "answer-success",
  "answer-failure",
  "answer-interrupted",
]
export default {
  title: "AI Craft/Conversation/Answer icons",
  id: "answer-icons",
  parameters: {
    layout: "fullscreen",
  },
}
export const Grids = {
  render: () => (
    <div
      data-slot="answer-icons"
      className="flex min-h-dvh flex-wrap content-start gap-4 bg-v2-background-bg-base p-6 text-v2-text-text-base"
    >
      {NAMES.map((name) => (
        <div className="flex w-40 min-w-0 items-center gap-1.5">
          <span className="flex h-[22px] shrink-0 items-center">
            <Icon aria-hidden="true" name={name} size="small" />
          </span>
          <span className="min-w-0 truncate text-[13px] leading-[18px]">{name}</span>
        </div>
      ))}
    </div>
  ),
}
