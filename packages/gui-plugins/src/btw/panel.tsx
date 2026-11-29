import { useState, useMemo } from "react"
import { produce } from "immer"
import { Button } from "@aicraft/ui/button"
import { useI18n } from "@aicraft/ui/context/i18n"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { TextShimmer } from "@aicraft/ui/text-shimmer"
import { Tooltip } from "@aicraft/ui/tooltip"
import { showToast } from "@aicraft/ui/toast"
import { Markdown } from "@aicraft/session-ui/markdown"
import { usePlugin, type MountedSession } from "@aicraft/aix/gui"
import type { BtwModel } from "./model"
/** @jsxImportSource react */
export default function SessionBtwPanel(props: { btw: BtwModel; session: MountedSession; id: string }) {
  const ctx = usePlugin()
  const i18n = useI18n()
  const system = ctx.system
  const chat = () => props.btw.entry(props.session, props.id)
  const question = () => chat()?.question
  const answer = () => chat()?.answer
  // New primitive tokens clear the copied mark when text changes without being proxied by the store.
  const shownQuestion = useMemo(() => Symbol(), [question()])
  const shownAnswer = useMemo(() => Symbol(), [answer()])
  const [copied, setCopied] = useState<{
    question?: symbol
    answer?: symbol
  }>(() => ({}))
  const isQuestionCopied = () => copied.question === shownQuestion
  const isAnswerCopied = () => copied.answer === shownAnswer
  const timefmt = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.locale(), {
        timeStyle: "short",
      }),
    [],
  )
  const numfmt = useMemo(() => new Intl.NumberFormat(i18n.locale()), [])
  const agentLabel = useMemo(() => {
    const agent = chat()?.agent
    return agent ? agent[0]?.toUpperCase() + agent.slice(1) : ""
  }, [])
  const modelLabel = useMemo(() => {
    const model = chat()?.model
    if (!model) return ""
    const ref = props.session.directory
      ? {
          directory: props.session.directory,
        }
      : undefined
    const models = props.session.server.data.location.model.list(ref)
    const found = models?.findLast(
      (item) => item.providerID === model.providerID && item.id === model.id && item.status !== "deprecated",
    )
    const name = found?.name ?? model.id
    if (!model.variant || model.variant === "default") return name
    return i18n.t("ui.message.modelVariant", {
      model: name,
      variant: model.variant[0]?.toUpperCase() + model.variant.slice(1),
    })
  }, [])
  const userMeta = useMemo(
    () => [agentLabel, modelLabel].filter(Boolean).join("\u00A0\u00B7\u00A0"),
    [agentLabel, modelLabel],
  )
  const stamp = useMemo(() => {
    const created = chat()?.created
    return created !== undefined ? timefmt.format(created) : ""
  }, [timefmt])
  const durationLabel = useMemo(() => {
    const ms = chat()?.duration
    if (ms === undefined || !(ms >= 0)) return ""
    const total = Math.round(ms / 1000)
    if (total < 60)
      return i18n.t("ui.message.duration.seconds", {
        count: numfmt.format(total),
      })
    return i18n.t("ui.message.duration.minutesSeconds", {
      minutes: numfmt.format(Math.floor(total / 60)),
      seconds: numfmt.format(total % 60),
    })
  }, [numfmt])
  const answerMeta = useMemo(
    () => [agentLabel, modelLabel, durationLabel].filter(Boolean).join(" \u00B7 "),
    [agentLabel, modelLabel, durationLabel],
  )
  const copyQuestion = () => {
    const value = question()
    if (!value) return
    void system.copy(value).then(
      () =>
        setCopied((copied) =>
          produce(copied, (draft) => {
            draft.question = shownQuestion
          }),
        ),
      () =>
        showToast({
          title: ctx.t("common.requestFailed"),
        }),
    )
  }
  const copy = () => {
    const value = answer()
    if (!value) return
    void system.copy(value).then(
      () =>
        setCopied((copied) =>
          produce(copied, (draft) => {
            draft.answer = shownAnswer
          }),
        ),
      () =>
        showToast({
          title: ctx.t("common.requestFailed"),
        }),
    )
  }
  return (
    <div className="flex h-full min-h-0 flex-col bg-v2-background-bg-base" data-slot="session-btw-panel">
      <div className="min-h-0 flex-1 overflow-y-auto" data-scrollable>
        <div className="min-w-0 w-full max-w-full px-4 pt-6 pb-8 md:max-w-session md:mx-auto md:px-6">
          <div data-component="user-message">
            <div data-slot="user-message-body">
              <div data-slot="user-message-text" dir="auto">
                {question()}
              </div>
            </div>
            {question() && (
              <div data-slot="user-message-copy-wrapper">
                <span data-slot="user-message-meta-wrap">
                  {userMeta && (
                    <span data-slot="user-message-meta" className="text-12-regular text-text-weak cursor-default">
                      {userMeta}
                    </span>
                  )}
                  {userMeta && stamp && (
                    <span data-slot="user-message-meta-sep" className="text-12-regular text-text-weak cursor-default">
                      {"\u00A0\u00B7\u00A0"}
                    </span>
                  )}
                  {stamp && (
                    <span data-slot="user-message-meta-tail" className="text-12-regular text-text-weak cursor-default">
                      {stamp}
                    </span>
                  )}
                </span>
                <Tooltip
                  appearance="compact"
                  value={
                    isQuestionCopied() ? (
                      <span>{i18n.t("ui.message.copied")}</span>
                    ) : (
                      <span>{i18n.t("ui.message.copyMessage")}</span>
                    )
                  }
                  placement="top"
                  gutter={4}
                >
                  <IconButton
                    size="normal"
                    variant="ghost-muted"
                    icon={<Icon name={isQuestionCopied() ? "check" : "outline-copy"} size="small" />}
                    aria-label={isQuestionCopied() ? i18n.t("ui.message.copied") : i18n.t("ui.message.copyMessage")}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={copyQuestion}
                  />
                </Tooltip>
              </div>
            )}
          </div>

          {props.btw.pending(props.id) ? (
            <div
              data-component="session-working"
              role="status"
              className="flex h-9 items-center pt-3 text-[15px] font-[530] leading-text-compact"
            >
              <TextShimmer text={ctx.t("session.timeline.working")} active />
            </div>
          ) : props.btw.error(props.session, props.id) ? (
            <div className="flex flex-col items-start gap-3 pt-4">
              <div className="text-13-regular text-text-weak">{ctx.t("error")}</div>
              <Button size="small" variant="outline" onClick={() => props.btw.retry(props.session, props.id)}>
                {ctx.t("retry")}
              </Button>
            </div>
          ) : answer() ? (
            (text) => (
              <div data-component="text-part">
                <div data-slot="text-part-body">
                  <Markdown text={text()} className="text-14-regular" />
                </div>
                <div data-slot="text-part-copy-wrapper">
                  <Tooltip
                    appearance="compact"
                    value={isAnswerCopied() ? <span>{ctx.t("common.copied")}</span> : <span>{ctx.t("copy")}</span>}
                    placement="top"
                    gutter={4}
                  >
                    <IconButton
                      size="normal"
                      variant="ghost-muted"
                      icon={<Icon name={isAnswerCopied() ? "check" : "outline-copy"} size="small" />}
                      aria-label={isAnswerCopied() ? ctx.t("common.copied") : ctx.t("copy")}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={copy}
                    />
                  </Tooltip>
                  {answerMeta && (
                    <span data-slot="text-part-meta" className="text-12-regular text-text-weak cursor-default">
                      {answerMeta}
                    </span>
                  )}
                </div>
              </div>
            )
          ) : null}
        </div>
      </div>
    </div>
  )
}
