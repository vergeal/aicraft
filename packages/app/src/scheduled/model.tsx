/** @jsxImportSource react */
import { ClientError, type ScheduleInfo } from "@aicraft/client/promise"
import { ConfirmDialog } from "@aicraft/ui/confirm-dialog"
import { useDialog } from "@aicraft/ui/context/dialog"
import { getFilename } from "@aicraft/util/path"
import { Option, Schema } from "effect"
import { useEffect, useRef, useState } from "react"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { errorMessage } from "@/shell/layout/helpers"
import { showToast } from "@/shell/notifications/toast"
import { SCHEDULED_FILTERS, useLayout, type ScheduledFilter } from "@/shell/state/layout"
import { parseSchedule, schedulePrompt } from "./cron"
import { taskName } from "./describe"
import { tasksOf, transition, type TaskEvent, type TaskState } from "./machine"
import { NewScheduledTaskDialog, type NewTaskInput } from "./new-dialog"
import { mergeRecurrence, recurrenceOfCron, whenOf } from "./recurrence"
export { SCHEDULED_FILTERS }
export type Filter = ScheduledFilter
export const FILTER_LABELS: Record<Filter, string> = {
  all: "scheduled.filter.all",
  active: "scheduled.filter.active",
  paused: "scheduled.filter.paused",
  failed: "scheduled.filter.failed",
}
type RunLog = {
  id: string
  at: number
  text: string
}
type Logs =
  | {
      status: "idle"
    }
  | {
      status: "loading"
    }
  | {
      status: "ready"
      entries: RunLog[]
    }
  | {
      status: "failed"
    }

/** The API answers 403 when experimental.schedules is off where the Session lives. */
function isDisabled(error: ClientError) {
  if (error.reason !== "UnexpectedStatus") return false
  const status = Schema.decodeUnknownOption(
    Schema.Struct({
      status: Schema.Number,
    }),
  )(error.cause)
  return Option.match(status, {
    onNone: () => false,
    onSome: (cause) => cause.status === 403,
  })
}

/** A failed outcome is the one filter that reads the result rather than the lifecycle status. */
export function matches(task: ScheduleInfo, filter: Filter) {
  if (filter === "all") return true
  if (filter === "failed") return task.lastOutcome === "failed"
  return task.status === filter
}
export function promptOf(task: ScheduleInfo) {
  return task.action.type === "prompt" ? task.action.prompt : ""
}

/** A failed last run outranks the lifecycle status, so a task that just broke never reads as healthy. */
export function toneOf(task: ScheduleInfo): "success" | "danger" | "neutral" {
  if (task.lastOutcome === "failed") return "danger"
  return task.status === "active" ? "success" : "neutral"
}

/** The first line of the last output, so a run row stays one line. */
export function outputPreview(task: ScheduleInfo) {
  return task.lastOutput
    ?.split("\n")
    .find((line) => line.trim())
    ?.trim()
}

/**
 * The scheduled-task model: the task list, the open task and its execution log. The navigation column and the
 * detail surface share one instance so pausing or deleting a task reads the same everywhere.
 */
export function createScheduled() {
  const language = useLanguage()
  const servers = useServers()
  const global = useGlobal()
  const dialog = useDialog()
  const layout = useLayout()
  const connection = servers.list[0]
  const context = connection ? global.serverCtx(ServerConnection.key(connection)) : undefined
  const api = context?.sdk.api
  const [state, setState] = useState<TaskState>({
    status: "loading",
  })
  const dispatch = (event: TaskEvent) => setState((current) => transition(current, event))
  const [query, setQuery] = useState("")
  const [busy, setBusy] = useState<string>()
  const filter = layout.destination.scheduled.filter
  const setFilter = (next: Filter) => layout.destination.scheduled.setFilter(next)
  const selected = layout.destination.scheduled.selected
  const setSelected = (id: string | undefined) => layout.destination.scheduled.setSelected(id)
  // An async load decides whether its result is still wanted after it returns, so it reads the
  // selection that is current then, not the one captured when it started.
  const latestSelection = useRef(selected)
  useEffect(() => {
    latestSelection.current = selected
  }, [selected])
  const tasks = tasksOf(state)

  /** A task only stores its session, so the project name comes from that session's directory. */
  const projects = new Map(
    (context?.data.session.list() ?? []).map((session) => [session.id, session.location.directory] as const),
  )
  const directoryOf = (task: ScheduleInfo) => (task.sessionID ? projects.get(task.sessionID) : undefined)

  /** The projects a task can run in: the known worktrees, with the current session's folder when it is not one yet. */
  const knownProjects = (context?.projects.unique ?? []).map((project) => ({
    directory: project.worktree,
    name: project.name || getFilename(project.worktree),
  }))
  const currentDirectory = context?.data.session.list()[0]?.location.directory
  const projectOptions =
    currentDirectory && !knownProjects.some((option) => option.directory === currentDirectory)
      ? [
          {
            directory: currentDirectory,
            name: getFilename(currentDirectory),
          },
          ...knownProjects,
        ]
      : knownProjects
  const projectOf = (task: ScheduleInfo) => {
    const directory = directoryOf(task)
    if (!directory) return undefined
    return projectOptions.find((option) => option.directory === directory)?.name ?? getFilename(directory)
  }
  const load = async () => {
    if (!api) return
    dispatch({
      type: "load.started",
    })
    try {
      dispatch({
        type: "load.succeeded",
        tasks: await api.experimental.schedule.list({}),
      })
    } catch (error) {
      dispatch({
        type: "load.failed",
        message: errorMessage(error, language.t("common.requestFailed")),
      })
    }
  }
  const [logs, setLogs] = useState<Logs>({
    status: "idle",
  })

  /** Every scheduled run leaves one assistant message in its backing session; that is the execution log. */
  const loadLogs = async (task: ScheduleInfo) => {
    const sessionID = task.sessionID
    if (!api || !sessionID) {
      setLogs({
        status: "ready",
        entries: [],
      })
      return
    }
    const taskID = task.id
    setLogs({
      status: "loading",
    })
    try {
      const result = await api.message.list({
        sessionID,
        order: "desc",
        limit: 30,
      })
      if (latestSelection.current !== taskID) return
      setLogs({
        status: "ready",
        entries: result.data.flatMap((message) => {
          if (message.type !== "assistant") return []
          const text = message.content
            .flatMap((part) => (part.type === "text" && part.text.trim() ? [part.text.trim()] : []))
            .join("\n\n")
          return text
            ? [
                {
                  id: message.id,
                  at: message.time.created,
                  text,
                },
              ]
            : []
        }),
      })
    } catch {
      if (latestSelection.current === taskID)
        setLogs({
          status: "failed",
        })
    }
  }

  // The open task's log follows the selection, once there is a list to find it in.
  const listReady = tasksOf(state).length > 0 || state.status === "ready"
  const selectedTask = selected === undefined ? undefined : tasks.find((item) => item.id === selected)
  useEffect(() => {
    if (!listReady) return
    if (!selectedTask) {
      setLogs({
        status: "idle",
      })
      return
    }
    void loadLogs(selectedTask)
  }, [selected, listReady])
  useEffect(() => {
    if (api) void load()
  }, [api])

  // The rows the page shows: the current filter, then the search text, active first and due soonest first.
  const needle = query.trim().toLocaleLowerCase()
  const visible = tasks
    .filter((task) => matches(task, filter))
    .filter((task) => {
      if (!needle) return true
      return `${task.name ?? ""}\n${promptOf(task)}`.toLocaleLowerCase().includes(needle)
    })
    .toSorted((a, b) => {
      if (a.status !== b.status) return a.status === "active" ? -1 : b.status === "active" ? 1 : 0
      return (a.nextDueAt ?? Infinity) - (b.nextDueAt ?? Infinity)
    })
  const countOf = (key: ScheduledFilter) => tasks.filter((task) => matches(task, key)).length
  const counts: Record<ScheduledFilter, number> = {
    all: countOf("all"),
    active: countOf("active"),
    paused: countOf("paused"),
    failed: countOf("failed"),
  }
  const current = visible.find((task) => task.id === selected)

  // Keeping the selection inside the visible rows needs the row identities, not the array a
  // render just built; a fresh array in the dependency list would re-run this every render.
  const visibleKeys = visible.map((task) => task.id).join("\n")
  useEffect(() => {
    if (selected && visible.some((task) => task.id === selected)) return
    setSelected(visible[0]?.id)
  }, [visibleKeys, selected])
  const replace = (task: ScheduleInfo) =>
    dispatch({
      type: "task.upserted",
      task,
    })
  const setStatus = async (task: ScheduleInfo, action: "pause" | "resume") => {
    if (!api || busy) return
    setBusy(task.id)
    try {
      const updated =
        action === "pause"
          ? await api.experimental.schedule.pause({
              scheduleID: task.id,
            })
          : await api.experimental.schedule.resume({
              scheduleID: task.id,
            })
      replace(updated)
    } catch (error) {
      const failure = error instanceof ClientError ? error : undefined
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description:
          failure && isDisabled(failure)
            ? language.t("scheduled.disabled.description")
            : errorMessage(error, language.t("common.requestFailed")),
      })
    } finally {
      setBusy(undefined)
    }
  }
  const remove = async (task: ScheduleInfo) => {
    if (!api || busy) return
    setBusy(task.id)
    try {
      await api.experimental.schedule.delete({
        scheduleID: task.id,
      })

      // The backing session only exists for this task, so it goes with it instead of staying archived forever.
      if (task.sessionID)
        await api.session
          .remove({
            sessionID: task.sessionID,
          })
          .catch(() => {})
      dispatch({
        type: "task.removed",
        id: task.id,
      })
      if (selected === task.id) setSelected(undefined)
    } catch (error) {
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: errorMessage(error, language.t("common.requestFailed")),
      })
    } finally {
      setBusy(undefined)
    }
  }
  const infer = async (prompt: string) => {
    if (!api) return
    try {
      const generated = await api.experimental.generate.text({
        prompt: schedulePrompt(prompt),
      })
      return parseSchedule(generated.text)
    } catch {
      return
    }
  }
  const create = async (input: NewTaskInput) => {
    if (!api) return false
    try {
      // Reading the prompt belongs to saving: the dialog only collected the cadence and the details the user
      // cares about, and everything else about the time comes from the prompt here. Hourly and custom already
      // describe their own time, so they do not need a model call.
      const timed = input.recurrence.kind !== "hourly" && input.recurrence.kind !== "cron"
      const inferred = timed ? await infer(input.prompt) : undefined
      const recurrence = mergeRecurrence(input.recurrence, inferred ? recurrenceOfCron(inferred.cron) : undefined)
      const tz = readTimeZone(inferred?.timezone) ?? input.tz
      const session = await api.session.create({
        location: {
          directory: input.directory,
        },
        title: input.name,
        permissions: input.permissions,
      })
      try {
        const created = await api.experimental.schedule.create({
          sessionID: session.id,
          name: input.name,
          prompt: input.prompt,
          when: whenOf(recurrence, tz),
        })

        // New tasks start paused; the user enables one from the task list once it looks right.
        const saved = await api.experimental.schedule
          .pause({
            scheduleID: created.id,
          })
          .catch(() => created)

        // The task owns this session as its execution unit. Archiving keeps it out of conversations and tabs;
        // its assistant messages are the execution log shown in the task detail.
        await api.session
          .update({
            sessionID: session.id,
            archived: true,
          })
          .catch(() => {})
        replace(saved)
        setSelected(saved.id)
        setFilter("all")
        setQuery("")

        // A create that lands before the first listing finished still has to appear.
        if (state.status === "loading") void load()
        return true
      } catch (error) {
        // A task that never saved must not leave a visible empty session behind.
        await api.session
          .remove({
            sessionID: session.id,
          })
          .catch(() => {})
        throw error
      }
    } catch (error) {
      const failure = error instanceof ClientError ? error : undefined
      const disabled = failure !== undefined && isDisabled(failure)
      showToast({
        variant: "error",
        title: disabled ? language.t("scheduled.disabled.title") : language.t("scheduled.create.failed"),
        description: disabled
          ? language.t("scheduled.disabled.description")
          : errorMessage(error, language.t("common.requestFailed")),
      })
      return false
    }
  }
  const error = state.status === "error" ? state.message : undefined
  const openNew = () => {
    const directory = projectOptions[0]?.directory ?? ""
    void dialog.show(() => <NewScheduledTaskDialog projects={projectOptions} directory={directory} onCreate={create} />)
  }
  const confirmRemove = (task: ScheduleInfo) =>
    dialog.show(() => (
      <ConfirmDialog
        title={language.t("scheduled.detail.delete.title")}
        description={language.t("scheduled.detail.delete.description", {
          name: taskName(task, language),
        })}
        confirmLabel={language.t("scheduled.detail.delete.button")}
        cancelLabel={language.t("common.cancel")}
        tone="danger"
        onConfirm={() => void remove(task)}
      />
    ))
  return {
    state,
    tasks,
    visible,
    counts,
    current,
    logs,
    logEntries: logs.status === "ready" ? logs.entries : undefined,
    busy,
    error,
    query,
    setQuery,
    filter,
    setFilter,
    selected,
    setSelected,
    load,
    loadLogs,
    projectOf,
    setStatus,
    remove,
    openNew,
    confirmRemove,
  }
}
export type Scheduled = ReturnType<typeof createScheduled>

/** The model replies with an IANA zone; anything else falls back to the zone the dialog already showed. */
function readTimeZone(value: string | undefined) {
  if (!value) return undefined
  try {
    new Intl.DateTimeFormat("en", {
      timeZone: value,
    })
    return value
  } catch {
    return undefined
  }
}
