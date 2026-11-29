/** @jsxImportSource react */
import type { ScheduleInfo } from "@aicraft/client/promise"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { useLanguage } from "@/runtime/i18n/language"
import { createModuleSearch, ModuleGroup, ModuleHeader, ModulePage, ModuleSearch } from "@/shell/module-page"
import { useScheduled } from "./context"
import { describeOutcome, describeStatus, describeWhen, formatTime, taskName } from "./describe"
import { outputPreview, promptOf, toneOf } from "./model"
/**
 * The scheduled-task workspace: one fused page. Tasks are grouped by state, and a task card opens its facts,
 * prompt, execution log and actions in place.
 */
export function ScheduledScreen() {
  const language = useLanguage()
  const scheduled = useScheduled()
  const search = createModuleSearch()
  const [expanded, setExpanded] = createSignal<string>()
  const needle = () => search.query().trim().toLocaleLowerCase()
  const matches = (task: ScheduleInfo) => {
    if (!needle()) return true
    return `${task.name ?? ""}\n${promptOf(task)}`.toLocaleLowerCase().includes(needle())
  }
  const tasks = () => scheduled.tasks().filter(matches)
  const active = () => tasks().filter((task) => task.status === "active")
  const paused = () => tasks().filter((task) => task.status === "paused")
  const finished = () => tasks().filter((task) => task.status === "done")
  const toggle = (task: ScheduleInfo) => {
    const next = expanded === task.id ? undefined : task.id
    setExpanded(next)
    if (next) scheduled.setSelected(next)
  }
  const card = (task: ScheduleInfo) => (
    <article className="module-card" data-open={expanded === task.id ? "" : undefined}>
      <button
        type="button"
        className="module-card-head"
        aria-expanded={expanded === task.id}
        onClick={() => toggle(task)}
      >
        <span className="module-card-glyph" data-tone={task.lastOutcome === "failed" ? "failed" : task.status}>
          <Icon name="refresh" size="small" />
        </span>
        <span className="module-card-title">
          <strong className="truncate">{taskName(task, language)}</strong>
          <span className="module-card-meta">
            <span>{describeWhen(task, language)}</span>
            <span className="sep" aria-hidden="true" />
            <span>{describeStatus(task.status, language)}</span>
            {task.lastOutcome === "failed" && (
              <>
                <span className="sep" aria-hidden="true" />
                <span className="text-v2-state-fg-danger">{describeOutcome("failed", language)}</span>
              </>
            )}
            {task.nextDueAt && (
              <>
                <span className="sep" aria-hidden="true" />
                <span>{formatTime(task.nextDueAt)}</span>
              </>
            )}
          </span>
        </span>
        <Icon name="chevron-down" size="small" className="module-card-trail" />
      </button>
      {expanded === task.id && (
        <div className="module-card-body">
          <TaskBody task={task} />
        </div>
      )}
    </article>
  )
  return (
    <ModulePage label={language.t("scheduled.title")}>
      <ModuleHeader
        title={language.t("scheduled.title")}
        description={language.t("scheduled.description")}
        actions={
          <>
            <Button
              size="small"
              variant="ghost-muted"
              icon="magnifying-glass"
              aria-label={language.t("replica.nav.search")}
              onClick={search.show}
            />
            <Button size="small" variant="contrast" icon="plus" onClick={scheduled.openNew}>
              {language.t("scheduled.new")}
            </Button>
          </>
        }
      />

      {scheduled.error() && (
        <div className="scheduled-error" role="alert">
          <span className="scheduled-error-message">
            {language.t("scheduled.error.title")} · {scheduled.error()}
          </span>
          <Button size="small" variant="neutral" onClick={() => void scheduled.load()}>
            {language.t("scheduled.retry")}
          </Button>
        </div>
      )}

      {scheduled.state().status === "loading" && scheduled.tasks().length === 0 ? (
        <div className="flex justify-center py-16">
          <Loader />
        </div>
      ) : scheduled.tasks().length > 0 ? (
        <>
          {tasks().length === 0 && (
            <p className="py-8 text-center text-[13px] leading-5 text-v2-text-text-muted">
              {language.t("scheduled.empty.noMatch")}
            </p>
          )}
          {active().length > 0 && (
            <ModuleGroup title={language.t("scheduled.status.active")} count={active().length}>
              {active().map((item) => card)}
            </ModuleGroup>
          )}
          {paused().length > 0 && (
            <ModuleGroup title={language.t("scheduled.status.paused")} count={paused().length}>
              {paused().map((item) => card)}
            </ModuleGroup>
          )}
          {finished().length > 0 && (
            <ModuleGroup title={language.t("scheduled.status.done")} count={finished().length}>
              {finished().map((item) => card)}
            </ModuleGroup>
          )}
        </>
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <span className="flex size-10 items-center justify-center rounded-[var(--radius-card)] bg-v2-background-bg-layer-02 text-v2-text-text-faint">
            <Icon name="refresh" />
          </span>
          <p className="text-[13px] leading-5 font-medium">{language.t("scheduled.empty")}</p>
          <Button size="small" variant="neutral" icon="plus" onClick={scheduled.openNew}>
            {language.t("scheduled.new")}
          </Button>
        </div>
      )}

      <ModuleSearch
        state={search}
        label={language.t("replica.nav.search")}
        placeholder={language.t("scheduled.search.placeholder")}
        hint={
          needle()
            ? tasks().length
              ? language.plural("scheduled.search.results", tasks().length, {
                  count: tasks().length,
                })
              : undefined
            : undefined
        }
      >
        {tasks().length > 0 ? (
          tasks().map((task) => (
            <button
              type="button"
              className="module-search-hit"
              onClick={() => {
                setExpanded(task.id)
                scheduled.setSelected(task.id)
                search.close()
              }}
            >
              <Icon name="refresh" size="small" />
              <span className="module-search-hit-label">{taskName(task, language)}</span>
              <span className="text-[12px] text-v2-text-text-faint">{describeStatus(task.status, language)}</span>
            </button>
          ))
        ) : (
          <p className="module-search-empty">{language.t("scheduled.empty.noMatch")}</p>
        )}
      </ModuleSearch>
    </ModulePage>
  )
}

/** One task's facts and log, rendered inside its card. */
function TaskBody(props: { task: ScheduleInfo }) {
  const language = useLanguage()
  const scheduled = useScheduled()
  return (
    <>
      <div className="scheduled-stats">
        <div className="scheduled-stat">
          <div className="scheduled-stat-key">{language.t("scheduled.detail.next")}</div>
          <div className="scheduled-stat-value">{formatTime(props.task.nextDueAt)}</div>
        </div>
        <div className="scheduled-stat">
          <div className="scheduled-stat-key">{language.t("scheduled.detail.directory")}</div>
          <div className="scheduled-stat-value scheduled-stat-path">{scheduled.projectOf(props.task) ?? "—"}</div>
        </div>
        <div className="scheduled-stat">
          <div className="scheduled-stat-key">{language.t("scheduled.detail.runs")}</div>
          <div className="scheduled-stat-value">{props.task.runCount}</div>
        </div>
        <div className="scheduled-stat">
          <div className="scheduled-stat-key">{language.t("scheduled.detail.last")}</div>
          <div className="scheduled-stat-value scheduled-stat-path">
            {props.task.lastOutcome ? describeOutcome(props.task.lastOutcome, language) : "—"}
          </div>
        </div>
      </div>

      <div className="scheduled-section">
        <span className="scheduled-section-label">{language.t("scheduled.detail.recent")}</span>
        {props.task.lastFiredAt ? (
          <div className="scheduled-run">
            <span className="scheduled-dot" data-status={props.task.status} data-outcome={props.task.lastOutcome} />
            <span className="scheduled-run-when">{formatTime(props.task.lastFiredAt)}</span>
            <span className="scheduled-run-out">
              {outputPreview(props.task) ??
                (props.task.lastOutcome ? describeOutcome(props.task.lastOutcome, language) : "—")}
            </span>
            <span className="scheduled-run-right">
              {props.task.lastOutcome && (
                <span className="scheduled-badge" data-tone={toneOf(props.task)}>
                  {describeOutcome(props.task.lastOutcome, language)}
                </span>
              )}
            </span>
          </div>
        ) : (
          <div className="scheduled-run">
            <span className="scheduled-run-out">{language.t("scheduled.detail.recent.empty")}</span>
          </div>
        )}
      </div>

      <div className="scheduled-section">
        <span className="scheduled-section-label">{language.t("scheduled.detail.prompt")}</span>
        <pre className="scheduled-prompt">{promptOf(props.task)}</pre>
      </div>

      <div className="scheduled-section">
        <span className="scheduled-section-label">{language.t("scheduled.detail.logs")}</span>
        {scheduled.logs().status === "loading" ? (
          <p className="scheduled-log-status" role="status">
            <Loader className="size-3.5" />
            {language.t("scheduled.detail.logs.loading")}
          </p>
        ) : scheduled.logs().status === "failed" ? (
          <div className="scheduled-log-status">
            <span>{language.t("scheduled.detail.logs.failed")}</span>
            <Button size="small" variant="neutral" onClick={() => void scheduled.loadLogs(props.task)}>
              {language.t("scheduled.retry")}
            </Button>
          </div>
        ) : scheduled.logs().status === "ready" ? (
          scheduled.logEntries()?.length ? (
            <div className="scheduled-logs">
              {scheduled.logEntries().map((entry) => (
                <article className="scheduled-log">
                  <time className="scheduled-log-time">{formatTime(entry.at)}</time>
                  <pre className="scheduled-log-text">{entry.text}</pre>
                </article>
              ))}
            </div>
          ) : (
            <p className="scheduled-log-status">{language.t("scheduled.detail.logs.empty")}</p>
          )
        ) : null}
      </div>

      {props.task.lastOutput?.trim() && (
        <div className="scheduled-section">
          <span className="scheduled-section-label">{language.t("scheduled.detail.output")}</span>
          <pre className="scheduled-output">{props.task.lastOutput?.trim()}</pre>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {props.task.status !== "done" && (
          <Button
            size="small"
            variant="neutral"
            disabled={scheduled.busy() === props.task.id}
            onClick={() => void scheduled.setStatus(props.task, props.task.status === "paused" ? "resume" : "pause")}
          >
            {language.t(props.task.status === "paused" ? "scheduled.detail.resume" : "scheduled.detail.pause")}
          </Button>
        )}
        <Button
          size="small"
          variant="ghost-danger"
          icon="outline-trash"
          disabled={scheduled.busy() === props.task.id}
          onClick={() => void scheduled.confirmRemove(props.task)}
        >
          {language.t("scheduled.detail.delete")}
        </Button>
      </div>
    </>
  )
}
