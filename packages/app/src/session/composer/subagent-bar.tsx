/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { Keybind } from "@aicraft/ui/keybind"
import { Slash } from "@aicraft/ui/slash"
import { Spinner } from "@aicraft/ui/spinner"
import { useEffect } from "react"
import { useLanguage } from "@/runtime/i18n/language"
import { formatKeybind } from "@/shell/commands/command"
import { formatElapsed } from "./activity-chips"
export type SubagentStatus = "running" | "succeeded" | "failed" | "interrupted"

// A subagent session takes no prompts, so its composer slot is one quiet status line on the timeline's own surface:
// the run's state and duration, the agent, model and variant, and the way back.
export function SubagentBar(props: {
  agent?: string
  model?: {
    provider?: string
    name: string
    variant?: string
  }
  status?: SubagentStatus
  started: number
  ended?: number
  onBack: () => void
}) {
  const language = useLanguage()
  const [now, setNow] = createSignal(Date.now())

  // Only what is known shows, with one separator between neighbours.
  const parts = () => [
    ...(props.status ? (["status", "elapsed"] as const) : []),
    ...(props.agent ? (["agent"] as const) : []),
    ...(props.model ? (["model"] as const) : []),
  ]
  useEffect(() => {
    if (props.status !== "running") return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    useEffect(() => {
      return () => clearInterval(timer)
    }, [])
  }, [])
  return (
    // The timeline scrolls on underneath, so the line keeps its surface and fades the text passing into it.
    <div
      data-component="subagent-bar"
      className="relative flex h-8 w-full min-w-0 items-center gap-2 bg-v2-background-bg-base ps-3 pe-1.5 text-[13px] font-[400] leading-4 tracking-[-0.04px] whitespace-nowrap tabular-nums text-v2-text-text-faint before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-4 before:bg-[linear-gradient(to_top,var(--v2-background-bg-base),transparent)]"
    >
      {props.status && (
        <span className="flex size-4 shrink-0 items-center justify-center text-v2-icon-icon-faint">
          {props.status === "running" ? (
            <Spinner width={16} height={16} />
          ) : props.status === "succeeded" ? (
            <Icon name="check" size="small" />
          ) : props.status === "failed" ? (
            <Icon name="circle-xmark" size="small" />
          ) : props.status === "interrupted" ? (
            <Icon name="outline-xmark" size="small" />
          ) : null}
        </span>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {parts().map((part, index) => (
          <>
            {index() > 0 && <span aria-hidden="true">·</span>}
            {part === "status" && props.status ? (
              (status) => <span className="shrink-0">{language.t(`session.child.status.${status()}`)}</span>
            ) : part === "elapsed" ? (
              <span className="shrink-0">{formatElapsed((props.ended ?? now) - props.started, language.t)}</span>
            ) : part === "agent" && props.agent ? (
              (agent) => <span className="shrink-0 capitalize">{agent()}</span>
            ) : part === "model" && props.model ? (
              (model) => (
                <span data-slot="subagent-model" className="flex min-w-0">
                  {model().provider && (
                    <>
                      <span className="shrink-0">{model().provider}</span>
                      <Slash gap={4} />
                      <span className="sr-only">{" / "}</span>
                    </>
                  )}
                  <span className="truncate">{model().name}</span>
                  {/* Like the message metadata: the variant follows the name, dimmer, with no separator. */}
                  {model().variant !== "default" && model().variant && (
                    <>
                      <span className="sr-only"> </span>
                      <span className="ms-1 shrink-0 capitalize opacity-[0.66]">
                        {model().variant !== "default" && model().variant}
                      </span>
                    </>
                  )}
                </span>
              )
            ) : null}
          </>
        ))}
      </div>
      <Button
        type="button"
        variant="ghost-faint"
        size="small"
        className="shrink-0 gap-1.5 px-1.5"
        onClick={props.onBack}
      >
        {language.t("session.child.backToParent")}
        <span className="hidden sm:block">
          <Keybind keys={[formatKeybind("esc", language.t)]} variant="neutral" />
        </span>
      </Button>
    </div>
  )
}
