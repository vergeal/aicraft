/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { SessionElicitationDock } from "@/session/requests/session-elicitation-dock"
import { getRelativeTime } from "@/shell/time"
import { useLanguage } from "@/runtime/i18n/language"
import type { InboxItem, Inbox } from "./model"
const RESOLUTION_LABELS = {
  once: "inbox.detail.resolution.once",
  always: "inbox.detail.resolution.always",
  reject: "inbox.detail.resolution.reject",
  answered: "inbox.detail.resolution.answered",
  dismissed: "inbox.detail.resolution.dismissed",
} as const

/**
 * One inbox item's content inside its card: the facts a decision needs and the actions that close it. The card's
 * summary row already carries the title and its status, so this body starts at the details.
 */
export function InboxDetail(props: { item: InboxItem; inbox: Inbox; onOpen: () => void }) {
  const language = useLanguage()
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const decided = () => props.item.status !== "pending"
  const run = async (action: () => Promise<boolean>) => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    const accepted = await action()
    setBusy(false)
    if (!accepted) setFailed(true)
  }
  const decide = (decision: "once" | "always" | "reject") => run(() => props.inbox.decide(props.item, decision))
  const resources = () =>
    props.item.action.type === "permission" ? props.inbox.permission(props.item)?.resources : undefined
  const form = () => (props.item.action.type === "form" ? props.inbox.form(props.item) : undefined)
  const entry = () => props.inbox.entry(props.item)
  return (
    <div data-slot="inbox-detail-body" className="flex flex-col gap-3">
      <p className="text-[13px] leading-[22px] text-v2-text-text-muted">{props.item.summary}</p>

      <dl className="flex flex-col gap-1 text-[13px] leading-[var(--line-height-compact)]">
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-v2-text-text-faint">{language.t("inbox.detail.source")}</dt>
          <dd className="min-w-0 truncate">{props.item.source.name ?? props.item.source.id}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-24 shrink-0 text-v2-text-text-faint">{language.t("inbox.detail.created")}</dt>
          <dd className="min-w-0 truncate">{new Date(props.item.createdAt).toLocaleString(language.intl())}</dd>
        </div>
      </dl>

      {resources() && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] leading-[var(--line-height-compact)] text-v2-text-text-faint">
            {language.t("inbox.detail.resources")}
          </span>
          <ul className="flex flex-col gap-1">
            {resources().map((resource) => (
              <li className="rounded-[6px] bg-v2-background-bg-layer-01 px-2.5 py-1.5 font-mono text-[12px] leading-[var(--line-height-compact)] text-v2-text-text-base">
                {resource}
              </li>
            ))}
          </ul>
        </div>
      )}

      {form() && (
        <SessionElicitationDock
          request={{
            ...form(),
            location: entry()?.session.location,
          }}
          data={entry()?.ctx.data}
          onSubmit={(result) =>
            props.inbox.resolve(props.item, result.answer ? "answered" : "dismissed", result.summary)
          }
        />
      )}

      {failed && (
        <p className="text-[12px] leading-[var(--line-height-compact)] text-v2-state-fg-danger">
          {language.t("inbox.detail.failed")}
        </p>
      )}

      {props.item.resolution && (
        <div
          data-slot="inbox-detail-resolution"
          className="flex flex-col gap-1.5 rounded-[6px] bg-v2-background-bg-layer-01 px-3 py-2.5"
        >
          <div className="flex items-center gap-2 text-[12px] leading-[var(--line-height-compact)]">
            <span className="text-v2-text-text-base">
              {language.t(RESOLUTION_LABELS[props.item.resolution.decision])}
            </span>
            <span className="ms-auto text-v2-text-text-faint">
              {getRelativeTime(new Date(props.item.resolution.at).toISOString(), language.t)}
            </span>
          </div>
          {(props.item.resolution.answers?.length ? props.item.resolution.answers : undefined) && (
            <dl className="flex flex-col gap-1 text-[13px] leading-[var(--line-height-compact)]">
              {(props.item.resolution.answers?.length ? props.item.resolution.answers : undefined).map((answer) => (
                <div className="flex gap-2">
                  <dt className="w-24 shrink-0 truncate text-v2-text-text-faint">{answer.label}</dt>
                  <dd className="min-w-0 break-words">{answer.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      {props.item.status === "done" && !props.item.resolution && (
        <p className="text-[12px] leading-[var(--line-height-compact)] text-v2-text-text-muted">
          {language.t("inbox.detail.handled")}
        </p>
      )}

      {!decided() && (
        <div className="flex flex-wrap items-center gap-2">
          {props.item.kind === "approval" && (
            <>
              <Button size="small" variant="neutral" disabled={busy} onClick={() => props.onOpen()}>
                {language.t("inbox.detail.action.open")}
              </Button>
              <Button size="small" variant="neutral" disabled={busy} onClick={() => void decide("reject")}>
                {language.t("inbox.detail.action.reject")}
              </Button>
              <Button size="small" variant="neutral" disabled={busy} onClick={() => void decide("always")}>
                {language.t("inbox.detail.action.always")}
              </Button>
              <Button size="small" variant="contrast" disabled={busy} onClick={() => void decide("once")}>
                {language.t("inbox.detail.action.approve")}
              </Button>
            </>
          )}

          {props.item.kind === "question" && (
            <>
              <Button size="small" variant="neutral" disabled={busy} onClick={() => props.inbox.markSeen(props.item)}>
                {language.t("inbox.detail.action.later")}
              </Button>
              <Button size="small" variant="neutral" disabled={busy} onClick={() => props.onOpen()}>
                {language.t("inbox.detail.action.open")}
              </Button>
            </>
          )}

          {(props.item.kind === "failure" || props.item.kind === "output") && (
            <>
              <Button
                size="small"
                variant="neutral"
                disabled={busy}
                onClick={() => void run(async () => (props.inbox.resolve(props.item, "dismissed"), true))}
              >
                {language.t("inbox.detail.action.dismiss")}
              </Button>
              <Button size="small" variant="contrast" disabled={busy} onClick={() => props.onOpen()}>
                {language.t("inbox.detail.action.open")}
              </Button>
            </>
          )}

          {props.item.kind === "result" && (
            <>
              <Button size="small" variant="neutral" disabled={busy} onClick={() => props.inbox.markSeen(props.item)}>
                {language.t("inbox.detail.action.markRead")}
              </Button>
              <Button size="small" variant="contrast" disabled={busy} onClick={() => props.onOpen()}>
                {language.t("inbox.detail.action.open")}
              </Button>
            </>
          )}
        </div>
      )}

      {props.inbox.history(props.item) && (
        <div className="flex items-center">
          <Button size="small" variant="neutral" onClick={() => props.inbox.remove(props.item)}>
            {language.t("inbox.detail.action.delete")}
          </Button>
        </div>
      )}
    </div>
  )
}
