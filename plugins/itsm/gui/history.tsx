/** @jsxImportSource react */
import { usePlugin } from "@aicraft/aix/gui"
import type { Run, Template } from "../src/contract.js"
import type { Definition } from "./definition.js"
export interface HistoryProps {
  readonly runs: readonly Run[]
  readonly templates: readonly Template[]
  readonly onClear: () => void
  readonly onBack: () => void
}

/** 历史：倒序列出走过的工单，点开看当时填的值。 */
export function History(props: HistoryProps) {
  const ctx = usePlugin<Definition>()
  const templateName = (id: string) => props.templates.find((template) => template.id === id)?.name ?? id
  const statusCopy = (status: Run["status"]) =>
    status === "draft"
      ? ctx.t("history.status.draft")
      : status === "running"
        ? ctx.t("history.status.running")
        : status === "stopped"
          ? ctx.t("history.status.stopped")
          : status === "submitted"
            ? ctx.t("history.status.submitted")
            : ctx.t("history.status.failed")
  const tone = (status: Run["status"]) =>
    status === "submitted" ? "success" : status === "failed" ? "danger" : undefined
  const formatDate = (iso: string) => {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return ""
    return new Intl.DateTimeFormat(ctx.locale.locale(), {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date)
  }
  return (
    <div className="itsm-stack">
      <div className="itsm-head">
        <div className="itsm-head__text">
          <h2 className="itsm-head__title">{ctx.t("history.title")}</h2>
          <p className="itsm-head__description">{ctx.t("history.hint")}</p>
        </div>
        <div className="itsm-head__meta">
          {props.runs.length > 0 && (
            <>
              <span className="itsm-chip">
                {ctx.t("history.count", {
                  count: String(props.runs.length),
                })}
              </span>
              <ctx.ui.Button variant="ghost-muted" size="small" icon="trash" onClick={props.onClear}>
                {ctx.t("history.clear")}
              </ctx.ui.Button>
            </>
          )}
          <ctx.ui.Button variant="ghost" size="small" icon="outline-arrow-left" onClick={props.onBack}>
            {ctx.t("common.back")}
          </ctx.ui.Button>
        </div>
      </div>

      {props.runs.length > 0 ? (
        <div className="itsm-history">
          {props.runs.map((run) => (
            <article className="itsm-history__item">
              <div className="itsm-history__top">
                <span className="itsm-history__title" title={run.title}>
                  {run.title}
                </span>
                <span className="itsm-chip" data-tone={tone(run.status)}>
                  {statusCopy(run.status)}
                </span>
              </div>
              <span className="itsm-history__meta">
                {templateName(run.templateId)} · {formatDate(run.startedAt)}
              </span>
              {run.orderNo && (
                <span className="itsm-history__meta">
                  {ctx.t("run.order", {
                    number: run.orderNo ?? "",
                  })}
                </span>
              )}
              <div className="itsm-steps-static">
                {Object.entries(run.fields)
                  .slice(0, 4)
                  .map(([label, value]) => (
                    <span className="itsm-chip">
                      {label}: {value.length > 28 ? `${value.slice(0, 28)}…` : value}
                    </span>
                  ))}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="itsm-empty">
          <span className="itsm-empty__icon">
            <ctx.ui.Icon name="library" size="large" />
          </span>
          <p className="itsm-empty__title">{ctx.t("empty.history")}</p>
          <p className="itsm-empty__hint">{ctx.t("empty.history.hint")}</p>
        </div>
      )}
    </div>
  )
}
