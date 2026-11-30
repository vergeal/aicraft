/** @jsxImportSource react */
import { Select } from "@aicraft/ui/select"
import { Textarea } from "@aicraft/ui/textarea"
import { TextInput } from "@aicraft/ui/text-input"
import { Button } from "@aicraft/ui/button"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { useMemo } from "react"
import { Component } from "@aicraft/ui/react"
import { useLanguage } from "@/runtime/i18n/language"
import type { LocalProject } from "@/shell/state/layout"
import { type ServerConnection, useServers } from "@/runtime/server/registry"
import { useSettingsServers } from "@/settings/servers/inventory"
import { useSettings } from "@/settings/model"
import { ProjectFolder } from "@aicraft/ui/project-folder"
import { ProjectFolderMissing } from "./project-folder-missing"
import { ProjectOptions } from "./project-options"
import { ProjectKnowledge } from "./project-knowledge"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { createEditProjectModel } from "./project-model"
export const SettingsProjectGeneral: Component<{
  project: LocalProject
  server: ServerConnection.Any
  onOpenServer: () => void
}> = (props) => {
  const language = useLanguage()
  const model = createEditProjectModel(props)
  const servers = useSettingsServers()
  const registry = useServers()
  // Only a real project carries knowledge; the global workspace has none.
  const knowledgeID = props.project.id === "global" ? undefined : props.project.id
  return (
    <>
      <div className="settings-tab-header">
        <div className="settings-tab-header-row">
          <div className="settings-project-heading">
            <span className="settings-project-heading-badge" aria-hidden="true">
              <ProjectFolder className="settings-project-heading-icon" />
            </span>
            <div className="settings-tab-header-copy">
              <h2 className="settings-tab-title truncate">
                <bdi dir="auto">{model.defaultName}</bdi>
              </h2>
              <div className="settings-project-subtitle">
                <bdi dir="ltr" className="settings-project-path">
                  {props.project.worktree}
                </bdi>
                {servers().length > 1 && (
                  <button type="button" className="project-settings-server-link" onClick={() => props.onOpenServer()}>
                    <bdi dir="auto">{registry.label(props.server)}</bdi>
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="settings-tab-header-actions">
            <ProjectSaveActions model={model} />
            <ProjectOptions server={props.server} project={props.project} />
          </div>
        </div>
      </div>

      <div className="settings-tab-body settings-project-page" aria-busy={model.saving()}>
        <ProjectFolderMissing />
        {model.error() && (
          <div className="settings-project-save-error" role="alert">
            <Icon name="outline-hexagonal-warning" aria-hidden="true" />
            <span>{model.error()}</span>
          </div>
        )}
        <SettingsList>
          <SettingsRow
            title={language.t("project.settings.name.title")}
            description={language.t("project.settings.name.description")}
            className="settings-project-field"
          >
            <div className="settings-project-name">
              <TextInput
                data-action="settings-project-name"
                className="!w-full"
                type="text"
                appearance="large"
                value={model.draft().name}
                placeholder={model.folderName}
                aria-label={language.t("project.settings.name.title")}
                disabled={model.saving()}
                onInput={(event) => model.setField("name", event.currentTarget.value)}
              />
            </div>
          </SettingsRow>

          {props.project.id !== "global" && (
            <SettingsRow
              title={language.t("project.settings.prompt.title")}
              description={language.t("project.settings.prompt.description")}
              className="settings-project-field"
            >
              <Textarea
                data-action="settings-project-prompt"
                className="!w-full"
                rows={6}
                autoResize
                autoResizeMax={360}
                value={model.draft().prompt}
                placeholder={language.t("project.settings.prompt.placeholder")}
                aria-label={language.t("project.settings.prompt.title")}
                spellCheck={false}
                disabled={model.saving()}
                onInput={(event) => model.setField("prompt", event.currentTarget.value)}
              />
            </SettingsRow>
          )}

          <SettingsRow
            title={language.t("dialog.project.edit.worktree.startup")}
            description={language.t("project.settings.worktree.startup.description")}
            className="settings-project-field"
          >
            <div className="settings-project-field-body">
              <Textarea
                className="!w-full [&_[data-slot=textarea-v2-textarea]]:font-mono"
                rows={5}
                value={model.draft().startup}
                placeholder={language.t("dialog.project.edit.worktree.startup.placeholder")}
                aria-label={language.t("dialog.project.edit.worktree.startup")}
                spellCheck={false}
                disabled={model.saving()}
                onInput={(event) => model.setField("startup", event.currentTarget.value)}
              />
              <div className="settings-project-field-hint flex flex-col">
                <span>{inlineVariables(language.t("project.settings.worktree.startup.hint.base"))}</span>
                <span>{inlineVariables(language.t("project.settings.worktree.startup.hint.new"))}</span>
              </div>
            </div>
          </SettingsRow>

          <AutoAcceptPermissionsSetting model={model} />
        </SettingsList>

        {knowledgeID && (
          <section className="settings-section">
            <h3 className="settings-section-title">{language.t("project.settings.knowledge.title")}</h3>
            <p className="settings-section-description">{language.t("project.settings.knowledge.description")}</p>
            <SettingsList>
              <ProjectKnowledge projectID={knowledgeID} />
            </SettingsList>
          </section>
        )}
      </div>
    </>
  )
}

// The page writes only on request, so the header carries the two controls that decide a draft: discard and save.
// The check is a short receipt, not a fourth phase, so it replaces the label for a moment instead of adding chrome.
const ProjectSaveActions: Component<{
  model: ReturnType<typeof createEditProjectModel>
}> = (props) => {
  const language = useLanguage()
  return (
    <>
      {props.model.dirty() && !props.model.saving() && (
        <Button size="small" variant="ghost" onClick={() => props.model.discard()}>
          {language.t("common.cancel")}
        </Button>
      )}
      <Button
        size="small"
        variant="contrast"
        className="settings-project-save"
        data-action="settings-project-save"
        disabled={!props.model.dirty() || props.model.saving()}
        onClick={() => props.model.save()}
      >
        {!props.model.saving() ? (
          props.model.status() === "saved" ? (
            <Icon name="check" aria-hidden="true" />
          ) : (
            language.t("common.save")
          )
        ) : (
          <Loader className="size-4" aria-hidden="true" />
        )}
      </Button>
    </>
  )
}

// A project uses the app-wide default unless it is explicitly turned on or off here. The choice is part of the
// draft, so it commits with the same Save button as the text fields instead of writing the moment it is picked.
const AutoAcceptPermissionsSetting: Component<{
  model: ReturnType<typeof createEditProjectModel>
}> = (props) => {
  const language = useLanguage()
  const settings = useSettings()
  const options = useMemo(
    () => [
      {
        value: undefined,
        label: settings.permissions.autoApproveDefault
          ? language.t("project.settings.autoAccept.default.on")
          : language.t("project.settings.autoAccept.default.off"),
      },
      {
        value: true,
        label: language.t("project.settings.autoAccept.on"),
      },
      {
        value: false,
        label: language.t("project.settings.autoAccept.off"),
      },
    ],
    [],
  )
  return (
    <SettingsRow
      title={language.t("command.permissions.autoaccept.enable")}
      description={language.t("project.settings.autoAccept.description")}
    >
      <Select
        data-action="settings-project-auto-accept-permissions"
        options={options}
        current={options.find((option) => option.value === props.model.draft().autoApprove)}
        value={(option) => String(option.value)}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        disabled={props.model.saving()}
        onSelect={(option) => option && props.model.setField("autoApprove", option.value)}
      />
    </SettingsRow>
  )
}
function inlineVariables(text: string) {
  return text
    .split(/(\$[A-Z][A-Z0-9_]*)/g)
    .map((part, index) => (index % 2 === 0 ? part : <code dir="ltr">{part}</code>))
}
