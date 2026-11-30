import { BackgroundMoveHint } from "./message-timeline"

export default {
  title: "AI Craft/Session/Background work",
  id: "session-background-work",
  parameters: {
    docs: {
      description: {
        component: "Production controls for moving blocking work and inspecting active background tasks.",
      },
    },
  },
}

export const InlineMoveHint = {
  render: () => (
    <div className="flex w-[696px] max-w-full flex-col items-start gap-4">
      <BackgroundMoveHint keybind={["Ctrl", "B"]} />
    </div>
  ),
}
