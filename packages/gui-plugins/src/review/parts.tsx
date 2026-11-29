/** @jsxImportSource react */
import { SessionReviewEmptyChangesV2 } from "@aicraft/session-ui/v2/session-review-empty-changes-v2"
import { SessionReviewEmptyNoGitV2 } from "@aicraft/session-ui/v2/session-review-empty-no-git-v2"
import { Button } from "@aicraft/ui/button"
import { Select } from "@aicraft/ui/select"
import { usePlugin } from "@aicraft/aix/gui"
import type { ChangeMode, ReviewModel } from "./model"
import type Review from "./index"
export function ReviewTitle(props: { review: ReviewModel }) {
  const ctx = usePlugin()
  const label = (option: ChangeMode) => {
    if (option === "git") return ctx.t("ui.sessionReview.title.git")
    if (option === "branch") return ctx.t("ui.sessionReview.title.branch")
    return ctx.t("ui.sessionReview.title.lastTurn")
  }
  return (
    props.review.canReview() &&
    props.review.options().length > 0 &&
    (props.review.options().length === 1 && props.review.options()[0] ? (
      <span className="inline-flex h-6 items-center ps-2 pe-1 text-[15px] leading-[var(--line-height-compact)] font-[530] tracking-[-0.04px] text-v2-text-text-base">
        {label(props.review.options().length === 1 && props.review.options()[0])}
      </span>
    ) : (
      <Select
        options={props.review.options()}
        current={props.review.mode()}
        label={label}
        placement="bottom-start"
        gutter={6}
        onSelect={(option) => option && props.review.setMode(option)}
      />
    ))
  )
}
export function ReviewEmpty(props: { review: ReviewModel; loadingClass: string }) {
  const ctx = usePlugin()
  const text = () => {
    if (props.review.mode() === "git") return ctx.t("empty.git")
    if (props.review.mode() === "branch") return ctx.t("empty.branch")
    return ctx.t("noChanges")
  }
  return props.review.diff().status === "loading" ? (
    <div className={props.loadingClass}>{ctx.t("loadingChanges")}</div>
  ) : props.review.diff().status === "no-vcs" ? (
    <div className="h-full flex flex-col">
      <SessionReviewEmptyNoGitV2 pending={props.review.initializingGit()} onInitGit={props.review.initializeGit} />
    </div>
  ) : props.review.diff().status === "offline" || props.review.diff().status === "error" ? (
    <div className="h-full pb-64 -mt-4 flex flex-col items-center justify-center">
      <ReviewUnavailable review={props.review} />
    </div>
  ) : (
    <div className="h-full pb-64 -mt-4 flex flex-col items-center justify-center text-center gap-6">
      <div className="text-14-regular text-text-weak max-w-56">{text()}</div>
    </div>
  )
}
export function ReviewPanelEmpty(props: { review: ReviewModel }) {
  const ctx = usePlugin()
  return props.review.diff().status === "loading" ? (
    <div className="px-6 py-4 text-text-weak">{ctx.t("loadingChanges")}</div>
  ) : props.review.diff().status === "no-vcs" ? (
    <SessionReviewEmptyNoGitV2 pending={props.review.initializingGit()} onInitGit={props.review.initializeGit} />
  ) : props.review.diff().status === "offline" || props.review.diff().status === "error" ? (
    <div className="h-full flex flex-col items-center justify-center">
      <ReviewUnavailable review={props.review} />
    </div>
  ) : (
    <SessionReviewEmptyChangesV2 />
  )
}

/** Why the changes cannot show: the server is unreachable, or their request failed and can be retried. */
function ReviewUnavailable(props: { review: ReviewModel }) {
  const ctx = usePlugin<typeof Review>()
  const failure = () => {
    const current = props.review.diff()
    return current.status === "error" ? current.failure : undefined
  }
  return failure() ? (
    <div role="alert" className="flex flex-col items-center gap-3 px-4 text-center">
      <div className="flex flex-col gap-1">
        <div className="text-13-regular text-text-strong">{ctx.t("load.failed")}</div>
        <div className="text-12-regular text-text-weak break-words">
          {failure().type === "timeout" ? ctx.t("load.timeout") : failure().message}
        </div>
      </div>
      <Button size="small" variant="contrast" onClick={() => props.review.retry()}>
        {ctx.t("common.retry")}
      </Button>
    </div>
  ) : (
    <div className="px-4 text-center text-14-regular text-text-weak max-w-56">{ctx.t("offline")}</div>
  )
}
