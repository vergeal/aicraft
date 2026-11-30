/** @jsxImportSource react */
import { getFilename } from "@aicraft/util/path"
import { useEffect, useMemo, useState } from "react";
import { useServer } from "@/runtime/server/current"
import { useLanguage } from "@/runtime/i18n/language"
import type { LocalProject } from "@/shell/state/layout"
import type { ServerConnection } from "@/runtime/server/registry"
import { showToast } from "@/shell/notifications/toast"
import { projectSettingsKey, useSettings } from "@/settings/model"
import {
  projectSaveBusy,
  projectSaveMessage,
  projectSaveStatus,
  projectSaveTransition,
  type ProjectDraft,
  type ProjectSaveEffect,
  type ProjectSaveEvent,
  type ProjectSavePatch,
  type ProjectSaveState,
} from "./project-save-machine"

// The page edits a draft; one project write carries every changed field, so the server sees one update per save
// instead of one per blurred field. The machine owns the phase, and this module only turns its effects into calls.
export function createEditProjectModel(props: { project: LocalProject; server: ServerConnection.Any }) {
  const language = useLanguage()
  const serverCtx = useServer().ctx
  const settings = useSettings()
  const folderName = useMemo(() => getFilename(props.project.worktree), [props.project.worktree])
  const defaultName = useMemo(() => props.project.name || folderName, [folderName, props.project.name])
  const autoApproveKey = () => projectSettingsKey(serverCtx.sdk.scope, props.project.id)
  const saved: ProjectDraft = {
    name: props.project.name?.trim() ?? "",
    prompt: props.project.prompt?.trim() ?? "",
    startup: props.project.commands?.start?.trim() ?? "",
    autoApprove: settings.permissions.autoApproveOverride(autoApproveKey()),
  }
  const [state, setState] = useState<ProjectSaveState>({
    type: "editing",
    draft: {
      ...saved,
      name: defaultName,
    },
    saved,
    attempt: 0,
  })
  let noticeTimer: ReturnType<typeof setTimeout> | undefined

  // An empty name means "use the folder name", so comparing the field to the folder name keeps that case clean.
  const normalize = (draft: ProjectDraft): ProjectDraft => ({
    name: draft.name.trim() === folderName ? "" : draft.name.trim(),
    prompt: draft.prompt.trim(),
    startup: draft.startup.trim(),
    autoApprove: draft.autoApprove,
  })
  const changes = (draft: ProjectDraft, previous: ProjectDraft): ProjectSavePatch => {
    const next = normalize(draft)
    const patch: ProjectSavePatch = {}
    if (next.name !== previous.name) patch.name = next.name
    if (next.prompt !== previous.prompt) patch.prompt = next.prompt
    if (next.startup !== previous.startup)
      patch.commands = {
        start: next.startup,
      }
    if (next.autoApprove !== previous.autoApprove) patch.autoApprove = next.autoApprove
    return patch
  }
  const persist = async (effect: ProjectSaveEffect) => {
    try {
      // The auto-accept override is a local setting; the rest is the server's project record. One Save still writes
      // both, so the page never shows a field that a second, hidden save path would commit later.
      const { autoApprove, ...projectPatch } = effect.patch
      if ("autoApprove" in effect.patch) {
        const key = autoApproveKey()
        if (!key) throw new Error(language.t("common.requestFailed"))
        settings.permissions.setAutoApproveOverride(key, autoApprove)
      }
      if (Object.keys(projectPatch).length > 0) {
        if (props.project.id && props.project.id !== "global") {
          const project = await serverCtx.sdk.api.project.update({
            projectID: props.project.id,
            ...projectPatch,
          })
          serverCtx.sync.project.update(project)
        } else {
          serverCtx.sync.project.meta(props.project.worktree, projectPatch)
        }
      }
      dispatch({
        type: "saved",
        attempt: effect.attempt,
        saved: normalize(effect.draft),
      })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : language.t("common.requestFailed")
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: message,
      })
      dispatch({
        type: "failed",
        attempt: effect.attempt,
        message,
      })
    }
  }
  const dispatch = (event: ProjectSaveEvent) => {
    const next = projectSaveTransition(state, event)
    setState(next.state)
    next.effects.forEach((effect) => void persist(effect))
  }

  // The check mark is a short receipt, not a state the page lingers in.
  useEffect(() => {
    if (projectSaveStatus(state) !== "saved") return
    clearTimeout(noticeTimer)
    noticeTimer = setTimeout(
      () =>
        dispatch({
          type: "dismiss",
        }),
      1600,
    )
  }, [state])
  useEffect(() => {
    return () => clearTimeout(noticeTimer)
  }, [])
  return {
    state,
    draft: () => state.draft,
    folderName,
    defaultName,
    dirty: () => Object.keys(changes(state.draft, state.saved)).length > 0,
    saving: () => projectSaveBusy(state),
    status: () => projectSaveStatus(state),
    error: () => projectSaveMessage(state),
    setField: <K extends keyof ProjectDraft>(field: K, value: ProjectDraft[K]) =>
      dispatch({
        type: "draft",
        field,
        value,
      }),
    save: () => {
      const current = state
      dispatch({
        type: "save",
        patch: changes(current.draft, current.saved),
      })
    },
    discard: () =>
      dispatch({
        type: "discard",
      }),
  }
}
