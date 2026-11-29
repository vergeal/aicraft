/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { TextInput } from "@aicraft/ui/text-input"
import { Textarea } from "@aicraft/ui/textarea"
import { useEffect } from "react"
import { createStore } from "@aicraft/ui/react"
import { useLanguage } from "@/runtime/i18n/language"
import { localTimeZone } from "./cron"
import { DEFAULT_RECURRENCE, type Recurrence, isValidCron } from "./recurrence"
export type PermissionScope = "default" | "read-only"
export type ProjectOption = {
  directory: string
  name: string
}
export type NewTaskInput = {
  name?: string
  prompt: string
  directory: string
  permissions?: Array<{
    action: string
    resource: string
    effect: "allow" | "deny" | "ask"
  }>
  /** The cadence the user picked; the exact time is read from the prompt when the task is saved. */
  recurrence: Recurrence
  tz: string
}

/** Short prompts cannot describe a time yet. */
const MIN_PROMPT = 4

/** Read-only keeps every read open and closes the two actions that can change the project or run commands. */
const READ_ONLY_PERMISSIONS = [
  {
    action: "edit",
    resource: "*",
    effect: "deny" as const,
  },
  {
    action: "shell",
    resource: "*",
    effect: "deny" as const,
  },
]
const FREQUENCY_OPTIONS = [
  {
    kind: "hourly",
    label: "scheduled.create.frequency.hourly",
  },
  {
    kind: "daily",
    label: "scheduled.create.frequency.daily",
  },
  {
    kind: "weekly",
    label: "scheduled.create.frequency.weekly",
  },
  {
    kind: "monthly",
    label: "scheduled.create.frequency.monthly",
  },
  {
    kind: "cron",
    label: "scheduled.create.frequency.custom",
  },
] as const
export function NewScheduledTaskDialog(props: {
  projects: ReadonlyArray<ProjectOption>
  directory?: string
  onCreate: (input: NewTaskInput) => Promise<boolean>
}) {
  const dialog = useDialog()
  const language = useLanguage()
  const [form, setForm] = createStore<{
    /** The dialog asks for the task first, then for where it runs. */
    step: 1 | 2
    name: string
    nameTouched: boolean
    prompt: string
    directory: string
    permission: PermissionScope
    recurrence: Recurrence
    tz: string
    submitting: boolean
  }>({
    step: 1,
    name: "",
    nameTouched: false,
    prompt: "",
    directory: props.directory ?? props.projects[0]?.directory ?? "",
    permission: "default",
    recurrence: {
      ...DEFAULT_RECURRENCE,
    },
    tz: localTimeZone(),
    submitting: false,
  })
  let formEl: HTMLDivElement | undefined

  // Each step starts at the top; otherwise the second step opens where the first one was scrolled to.
  const goToStep = (step: 1 | 2) => {
    setForm("step", step)
    formEl?.scrollTo({
      top: 0,
    })
  }

  // The name follows the first line until the user edits it, so a task is never left unnamed.
  useEffect(() => {
    if (form.nameTouched) return
    setForm("name", titleOf(form.prompt) ?? "")
  }, [])
  const custom = () => (form.recurrence.kind === "cron" ? form.recurrence : undefined)
  const chooseKind = (kind: Recurrence["kind"]) => {
    switch (kind) {
      case "hourly":
        return setForm("recurrence", {
          kind: "hourly",
          hours: 1,
        })
      case "daily":
        return setForm("recurrence", {
          kind: "daily",
          time: "09:00",
        })
      case "weekly":
        return setForm("recurrence", {
          kind: "weekly",
          days: [1],
          time: "09:00",
        })
      case "monthly":
        return setForm("recurrence", {
          kind: "monthly",
          day: 1,
          time: "09:00",
        })
      case "cron":
        return setForm("recurrence", {
          kind: "cron",
          cron: "0 9 * * *",
        })
    }
  }
  const setCron = (cron: string) =>
    setForm("recurrence", {
      kind: "cron",
      cron,
    })
  const validCron = () => form.recurrence.kind !== "cron" || isValidCron(form.recurrence.cron)
  const validTask = () => form.prompt.trim().length >= MIN_PROMPT && validCron()
  const valid = () => validTask() && form.directory.trim() !== ""
  const submit = async () => {
    if (!valid() || form.submitting) return
    setForm("submitting", true)
    try {
      const created = await props.onCreate({
        name: form.name.trim() || titleOf(form.prompt),
        prompt: form.prompt.trim(),
        directory: form.directory.trim(),
        permissions: form.permission === "read-only" ? READ_ONLY_PERMISSIONS : undefined,
        recurrence: form.recurrence,
        tz: form.tz,
      })

      // Keep the form and its values when the request failed, so the user can fix and retry.
      if (created) dialog.close()
    } finally {
      setForm("submitting", false)
    }
  }
  return (
    <Dialog fit className="scheduled-create">
      <DialogHeader>
        <DialogTitleGroup
          title={language.t("scheduled.create.title")}
          description={language.t("scheduled.create.description")}
        />
      </DialogHeader>

      <DialogBody className="scheduled-create-body">
        <div className="scheduled-create-layout">
          <div className="scheduled-create-form" data-scrollable ref={(el) => (formEl = el)}>
            <ol className="scheduled-steps">
              <li className="scheduled-step" data-state={form.step === 1 ? "current" : "done"}>
                <span className="scheduled-step-index">1</span>
                {language.t("scheduled.create.step.task")}
              </li>
              <li className="scheduled-step" data-state={form.step === 2 ? "current" : undefined}>
                <span className="scheduled-step-index">2</span>
                {language.t("scheduled.create.step.project")}
              </li>
            </ol>

            {form.step === 1 && (
              <>
                <label className="scheduled-field">
                  <span className="scheduled-field-label">{language.t("scheduled.create.name.label")}</span>
                  <TextInput
                    appearance="base"
                    value={form.name}
                    placeholder={language.t("scheduled.create.name.placeholder")}
                    onInput={(event) => {
                      setForm("nameTouched", true)
                      setForm("name", event.currentTarget.value)
                    }}
                  />
                  <small className="scheduled-field-hint">{language.t("scheduled.create.name.hint")}</small>
                </label>
                <label className="scheduled-field">
                  <span className="scheduled-field-label">{language.t("scheduled.create.prompt.label")}</span>
                  <Textarea
                    rows={5}
                    autoFocus
                    value={form.prompt}
                    placeholder={language.t("scheduled.create.prompt.placeholder")}
                    onInput={(event) => setForm("prompt", event.currentTarget.value)}
                  />
                </label>
                <div className="scheduled-field">
                  <span className="scheduled-field-label">{language.t("scheduled.create.schedule.label")}</span>
                  <div
                    className="scheduled-frequency"
                    role="radiogroup"
                    aria-label={language.t("scheduled.create.schedule.label")}
                  >
                    {FREQUENCY_OPTIONS.map((option) => (
                      <button
                        type="button"
                        className="scheduled-frequency-option"
                        role="radio"
                        aria-checked={form.recurrence.kind === option.kind}
                        onClick={() => chooseKind(option.kind)}
                      >
                        {language.t(option.label)}
                      </button>
                    ))}
                  </div>

                  {custom() && (
                    <div className="scheduled-schedule-detail">
                      <label className="scheduled-field">
                        <span className="scheduled-field-label">{language.t("scheduled.create.cron.label")}</span>
                        <TextInput
                          appearance="base"
                          className="scheduled-mono"
                          value={custom().cron}
                          invalid={!isValidCron(custom().cron)}
                          onInput={(event) => setCron(event.currentTarget.value)}
                        />
                      </label>
                      <small
                        className="scheduled-field-hint"
                        data-tone={isValidCron(custom().cron) ? undefined : "danger"}
                      >
                        {isValidCron(custom().cron)
                          ? language.t("scheduled.create.cron.hint")
                          : language.t("scheduled.create.cron.invalid")}
                      </small>
                    </div>
                  )}

                  <small className="scheduled-field-hint">{language.t("scheduled.create.schedule.hint")}</small>
                </div>
              </>
            )}

            {form.step === 2 && (
              <>
                <div className="scheduled-field">
                  <span className="scheduled-field-label">{language.t("scheduled.create.project.label")}</span>
                  {props.projects.length > 0 ? (
                    <div
                      className="scheduled-project-list"
                      role="radiogroup"
                      aria-label={language.t("scheduled.create.project.label")}
                    >
                      {props.projects.map((project) => (
                        <button
                          type="button"
                          className="scheduled-project"
                          role="radio"
                          aria-checked={form.directory === project.directory}
                          onClick={() => setForm("directory", project.directory)}
                        >
                          <span className="scheduled-project-icon">
                            <Icon name="folder" size="small" />
                          </span>
                          <span className="scheduled-project-body">
                            <span className="scheduled-project-name">{project.name}</span>
                            <span className="scheduled-project-path">{project.directory}</span>
                          </span>
                          {form.directory === project.directory && (
                            <Icon name="check" size="small" className="scheduled-project-check" />
                          )}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <TextInput
                      appearance="base"
                      className="scheduled-mono"
                      value={form.directory}
                      placeholder={language.t("scheduled.create.project.placeholder")}
                      onInput={(event) => setForm("directory", event.currentTarget.value)}
                    />
                  )}
                  <small className="scheduled-field-hint">{language.t("scheduled.create.project.hint")}</small>
                </div>
                <div className="scheduled-field">
                  <span className="scheduled-field-label">{language.t("scheduled.create.permission.label")}</span>
                  <div
                    className="scheduled-permission-list"
                    role="radiogroup"
                    aria-label={language.t("scheduled.create.permission.label")}
                  >
                    {(
                      [
                        {
                          scope: "default",
                          title: "scheduled.create.permission.default",
                          note: "scheduled.create.permission.default.description",
                        },
                        {
                          scope: "read-only",
                          title: "scheduled.create.permission.readonly",
                          note: "scheduled.create.permission.readonly.description",
                        },
                      ] as const
                    ).map((option) => (
                      <button
                        type="button"
                        className="scheduled-permission"
                        role="radio"
                        aria-checked={form.permission === option.scope}
                        onClick={() => setForm("permission", option.scope)}
                      >
                        <span className="scheduled-permission-radio" aria-hidden="true" />
                        <span className="scheduled-permission-body">
                          <span className="scheduled-permission-title">{language.t(option.title)}</span>
                          <span className="scheduled-permission-note">{language.t(option.note)}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </DialogBody>

      <DialogFooter>
        {form.submitting ? (
          <p className="scheduled-create-status" role="status">
            <Loader className="size-3.5" />
            {language.t("scheduled.create.saving")}
          </p>
        ) : (
          <p className="scheduled-create-note">{language.t("scheduled.create.footer.hint")}</p>
        )}
        <div className="scheduled-create-actions">
          {form.step === 2 ? (
            <>
              <Button variant="neutral" disabled={form.submitting} onClick={() => goToStep(1)}>
                {language.t("scheduled.create.back")}
              </Button>
              <Button variant="contrast" disabled={!valid() || form.submitting} onClick={() => void submit()}>
                {language.t("scheduled.create.submit")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="neutral" onClick={() => dialog.close()}>
                {language.t("common.cancel")}
              </Button>
              <Button variant="contrast" disabled={!validTask()} onClick={() => goToStep(2)}>
                {language.t("scheduled.create.next")}
              </Button>
            </>
          )}
        </div>
      </DialogFooter>
    </Dialog>
  )
}
function titleOf(prompt: string) {
  const line = prompt
    .split("\n")
    .map((value) => value.trim())
    .find(Boolean)
  return line ? line.slice(0, 60) : undefined
}
